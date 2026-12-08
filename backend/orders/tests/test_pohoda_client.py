import base64
import uuid
from types import SimpleNamespace
from unittest.mock import patch

import pytest
import requests

from orders import pohoda_client
from orders.pohoda_client import (
    PohodaConnectionError,
    PohodaProtocolError,
    build_invoice_xml,
    build_list_query_xml,
    build_print_request_xml,
    parse_invoice_response,
    parse_list_response,
    parse_print_response,
)


def _invoice(**overrides):
    fields = dict(
        request_id=uuid.uuid4(),
        order_number='TRK-2026-0001',
        currency='CZK',
        subtotal_amount=59900,
        shipping_cost_amount=5000,
        total_amount=64900,
        billing_snapshot={
            'full_name': 'Jana Nováková', 'company_name': '', 'ico': '', 'dic': '',
            'street': 'Horní 12', 'city': 'Vrchlabí', 'zip': '54301', 'country': 'CZ',
        },
        items_snapshot=[{'label': 'Bitcoin / Men / Black / M', 'unit_price': 59900, 'quantity': 1}],
    )
    fields.update(overrides)
    return SimpleNamespace(**fields)


def test_build_invoice_xml_contains_request_id_as_datapack_and_item_id(settings):
    settings.POHODA_ICO = '12345678'
    settings.POHODA_APPLICATION_NAME = 'Trikonos'
    settings.POHODA_VAT_RATE_PERCENT = '21'
    settings.POHODA_VAT_RATE_CODE = 'high'
    invoice = _invoice()

    xml_bytes = build_invoice_xml(invoice)
    xml_text = xml_bytes.decode('utf-8')

    request_id = str(invoice.request_id)
    assert f'id="{request_id}"' in xml_text
    assert xml_text.count(f'id="{request_id}"') == 2  # dataPack + dataPackItem
    assert invoice.order_number in xml_text
    assert 'Bitcoin / Men / Black / M' in xml_text
    assert 'Doprava' in xml_text  # shipping line included when shipping_cost_amount > 0


def test_build_invoice_xml_sends_net_prices_not_vat_inclusive(settings):
    """payVAT=false tells POHODA "ceny jsou bez DPH" - we send a precomputed
    net/VAT split ourselves. payVAT=true (confirmed live against a real
    mServer) makes POHODA treat our net amount as gross and recompute it
    wrong, e.g. net=82.64/VAT=17.36 came back as 68.30/14.34.
    """
    invoice = _invoice()

    xml_text = build_invoice_xml(invoice).decode('utf-8')

    assert '<inv:payVAT>false</inv:payVAT>' in xml_text


def test_build_invoice_xml_country_is_a_nested_ids_element(settings):
    """type.xsd defines country as typ:refType (a complex element with a
    nested ids/id/extId), not plain text - confirmed live: POHODA rejected
    a plain-text <typ:country>CZ</typ:country> as a schema violation.
    """
    invoice = _invoice()

    xml_text = build_invoice_xml(invoice).decode('utf-8')

    assert '<typ:country><typ:ids>CZ</typ:ids></typ:country>' in xml_text


def test_build_invoice_xml_omits_shipping_line_when_free(settings):
    settings.POHODA_ICO = ''
    invoice = _invoice(shipping_cost_amount=0)

    xml_text = build_invoice_xml(invoice).decode('utf-8')

    assert 'Doprava' not in xml_text


def test_build_invoice_xml_omits_blank_numbering_series(settings):
    settings.POHODA_NUMBERING_SERIES = ''
    invoice = _invoice()

    xml_text = build_invoice_xml(invoice).decode('utf-8')

    assert 'numberingSeries' not in xml_text


# Fixtures below mirror actual mServer responses captured against a real
# installation (programVersion 14209.11) - the official XSDs describe a
# shape that mServer does not actually produce in a couple of places (see
# the comments next to each parsing branch in pohoda_client.py).
_RESPONSE_SUCCESS = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd"
                   xmlns:rdc="http://www.stormware.cz/schema/version_2/documentresponse.xsd"
                   xmlns:inv="http://www.stormware.cz/schema/version_2/invoice.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="ok">
    <inv:invoiceResponse state="ok">
      <rdc:producedDetails>
        <rdc:id>42</rdc:id>
        <rdc:number>2026001</rdc:number>
      </rdc:producedDetails>
    </inv:invoiceResponse>
  </rsp:responsePackItem>
</rsp:responsePack>'''

# What STW-Check-Duplicity: true actually returns for a resent dataPack/
# dataPackItem id - a batch-level rejection with structured rsp:errorDetail/
# rsp:recordDuplicity entries (one per prior duplicate import), not a
# per-field rsp:detail/rsp:note as the schema docs would suggest.
_RESPONSE_DUPLICATE = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="error" note="Duplicate record already exists.">
    <rsp:errorDetail>
      <rsp:recordDuplicity>
        <rsp:agendaType>vydane_faktury</rsp:agendaType>
        <rsp:dateCreate>2026-12-08</rsp:dateCreate>
        <rsp:id>42</rsp:id>
        <rsp:number>2026001</rsp:number>
      </rsp:recordDuplicity>
    </rsp:errorDetail>
  </rsp:responsePackItem>
</rsp:responsePack>'''

# A business-rule rejection surfaces as an rdc:importDetails/rdc:detail
# entry with rdc:state=error (as opposed to the warning-level details that
# accompany a successful import, e.g. rounding adjustments).
_RESPONSE_REJECTED = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd"
                   xmlns:rdc="http://www.stormware.cz/schema/version_2/documentresponse.xsd"
                   xmlns:inv="http://www.stormware.cz/schema/version_2/invoice.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="error">
    <inv:invoiceResponse state="error">
      <rdc:importDetails>
        <rdc:detail>
          <rdc:state>error</rdc:state>
          <rdc:errno>603</rdc:errno>
          <rdc:note>Missing required field 'date'.</rdc:note>
        </rdc:detail>
      </rdc:importDetails>
    </inv:invoiceResponse>
  </rsp:responsePackItem>
</rsp:responsePack>'''

# A schema/envelope validation error (e.g. the real "missing required
# attribute" and "Text not allowed for element country" cases hit live)
# has no responsePackItem children at all - just a bare note attribute.
_RESPONSE_SCHEMA_ERROR = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="error" note="Document validation failed."/>
</rsp:responsePack>'''

# And when the whole dataPack is rejected (e.g. missing XML-import
# permission) there is no responsePackItem at all, only a root-level note.
_RESPONSE_TOP_LEVEL_ERROR = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" id="abc" state="error" note="User is not authorized."/>'''

_RESPONSE_UNKNOWN_SHAPE = b'<html><body>not pohoda</body></html>'


def test_parse_invoice_response_issued():
    result = parse_invoice_response(_RESPONSE_SUCCESS)

    assert result.outcome == 'issued'
    assert result.invoice_number == '2026001'
    assert result.internal_id == '42'


def test_parse_invoice_response_resolves_recordduplicity_as_issued():
    """STW-Check-Duplicity catches a resent request_id as a batch-level
    duplicate, which already carries the existing invoice's id/number -
    treated as 'issued' directly rather than a separate 'duplicate'
    outcome, since no further lookup is needed.
    """
    result = parse_invoice_response(_RESPONSE_DUPLICATE)

    assert result.outcome == 'issued'
    assert result.invoice_number == '2026001'
    assert result.internal_id == '42'


def test_parse_invoice_response_rejected():
    result = parse_invoice_response(_RESPONSE_REJECTED)

    assert result.outcome == 'rejected'
    assert result.error_code == '603'
    assert 'date' in result.error_message


def test_parse_invoice_response_schema_error_rejected_with_note():
    result = parse_invoice_response(_RESPONSE_SCHEMA_ERROR)

    assert result.outcome == 'rejected'
    assert result.error_message == 'Document validation failed.'


def test_parse_invoice_response_top_level_error_raises_protocol_error():
    with pytest.raises(PohodaProtocolError):
        parse_invoice_response(_RESPONSE_TOP_LEVEL_ERROR)


def test_parse_invoice_response_unknown_shape_raises_protocol_error():
    with pytest.raises(PohodaProtocolError):
        parse_invoice_response(_RESPONSE_UNKNOWN_SHAPE)


def test_post_raises_connection_error_on_timeout(settings):
    settings.POHODA_URL = 'http://pohoda.example/xml'
    settings.POHODA_USERNAME = 'user'
    settings.POHODA_PASSWORD = 'pass'
    settings.POHODA_CONNECT_TIMEOUT = 1
    settings.POHODA_READ_TIMEOUT = 1

    with patch('orders.pohoda_client.requests.post', side_effect=requests.Timeout):
        with pytest.raises(PohodaConnectionError):
            pohoda_client._post(b'<x/>')


def test_post_sends_stw_authorization_header(settings):
    settings.POHODA_URL = 'http://pohoda.example/xml'
    settings.POHODA_USERNAME = 'user'
    settings.POHODA_PASSWORD = 'pass'

    with patch('orders.pohoda_client.requests.post') as post:
        post.return_value.status_code = 200
        post.return_value.content = b'<ok/>'
        post.return_value.raise_for_status.return_value = None
        pohoda_client._post(b'<x/>')

    expected = 'Basic ' + base64.b64encode(b'user:pass').decode('ascii')
    assert post.call_args.kwargs['headers']['STW-Authorization'] == expected


def test_post_sends_stw_check_duplicity_header(settings):
    """Off by default on mServer - without it, a resent dataPack/
    dataPackItem id is not recognised as a duplicate at all (confirmed
    live: a resubmit created a second real invoice before this header was
    added).
    """
    settings.POHODA_URL = 'http://pohoda.example/xml'
    settings.POHODA_USERNAME = 'user'
    settings.POHODA_PASSWORD = 'pass'

    with patch('orders.pohoda_client.requests.post') as post:
        post.return_value.status_code = 200
        post.return_value.content = b'<ok/>'
        post.return_value.raise_for_status.return_value = None
        pohoda_client._post(b'<x/>')

    assert post.call_args.kwargs['headers']['STW-Check-Duplicity'] == 'true'


def test_build_print_request_and_parse_pdf_roundtrip():
    """printResponseType extends rdc:documentResponseType - the PDF bytes
    come back as rdc:printDetails/rdc:attachments/rdc:attachment/rdc:data,
    not prn:binaryData (that element only exists in the *request*, as the
    "give me inline data" flag).
    """
    pdf_bytes = b'%PDF-1.4 fake pdf content'
    xml_bytes = build_print_request_xml('42', '190')
    assert b'agenda="vydane_faktury"' in xml_bytes
    assert b'<ftr:id>42</ftr:id>' in xml_bytes
    assert b'<prn:id>190</prn:id>' in xml_bytes

    response = (
        b'<?xml version="1.0" encoding="utf-8"?>'
        b'<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" '
        b'xmlns:rdc="http://www.stormware.cz/schema/version_2/documentresponse.xsd" '
        b'xmlns:prn="http://www.stormware.cz/schema/version_2/print.xsd" id="abc" state="ok">'
        b'<rsp:responsePackItem state="ok"><prn:printResponse state="ok"><rdc:printDetails><rdc:attachments>'
        b'<rdc:attachment><rdc:idReport>190</rdc:idReport><rdc:data>'
        + base64.b64encode(pdf_bytes) +
        b'</rdc:data></rdc:attachment></rdc:attachments></rdc:printDetails></prn:printResponse>'
        b'</rsp:responsePackItem></rsp:responsePack>'
    )

    assert parse_print_response(response) == pdf_bytes


def test_parse_print_response_without_attachment_raises_protocol_error():
    with pytest.raises(PohodaProtocolError):
        parse_print_response(
            b'<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" state="ok">'
            b'<rsp:responsePackItem state="ok"/></rsp:responsePack>'
        )


def test_parse_print_response_rejected_item_raises_protocol_error():
    with pytest.raises(PohodaProtocolError):
        parse_print_response(
            b'<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" state="ok">'
            b'<rsp:responsePackItem state="error" note="Report not found."/></rsp:responsePack>'
        )


def test_build_list_query_xml_has_no_filter_and_required_attributes():
    """filterDocsType has no symVar field, and POHODA's SQL-like queryFilter
    rejected a plain "SymVar = '...'" with an opaque processing error on a
    real installation - exporting the full list and matching client-side
    (see parse_list_response) sidesteps that installation-specific quirk.
    invoiceVersion is required by list.xsd and was missing before.
    """
    xml_text = build_list_query_xml().decode('utf-8')

    assert 'invoiceVersion="2.0"' in xml_text
    assert '<lst:requestInvoice/>' in xml_text or '<lst:requestInvoice />' in xml_text


_LIST_RESPONSE_FOUND = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd"
                   xmlns:lst="http://www.stormware.cz/schema/version_2/list.xsd"
                   xmlns:inv="http://www.stormware.cz/schema/version_2/invoice.xsd"
                   xmlns:typ="http://www.stormware.cz/schema/version_2/type.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="ok">
    <lst:listInvoice state="ok">
      <lst:invoice>
        <inv:invoiceHeader>
          <inv:id>62</inv:id>
          <inv:number><typ:id>26</typ:id><typ:ids>2601</typ:ids><typ:numberRequested>260100013</typ:numberRequested></inv:number>
          <inv:symVar>TRK-2026-0001</inv:symVar>
        </inv:invoiceHeader>
      </lst:invoice>
      <lst:invoice>
        <inv:invoiceHeader>
          <inv:id>99</inv:id>
          <inv:number><typ:ids>2601</typ:ids><typ:numberRequested>260100099</typ:numberRequested></inv:number>
          <inv:symVar>TRK-2026-OTHER</inv:symVar>
        </inv:invoiceHeader>
      </lst:invoice>
    </lst:listInvoice>
  </rsp:responsePackItem>
</rsp:responsePack>'''

_LIST_RESPONSE_EMPTY = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="ok"><lst:listInvoice xmlns:lst="http://www.stormware.cz/schema/version_2/list.xsd" state="ok"/></rsp:responsePackItem>
</rsp:responsePack>'''

_LIST_RESPONSE_REJECTED = b'''<?xml version="1.0" encoding="utf-8"?>
<rsp:responsePack xmlns:rsp="http://www.stormware.cz/schema/version_2/response.xsd" id="abc" state="ok">
  <rsp:responsePackItem state="error" note="Missing required attribute invoiceVersion."/>
</rsp:responsePack>'''


def test_parse_list_response_finds_matching_symvar_among_several():
    result = parse_list_response(_LIST_RESPONSE_FOUND, 'TRK-2026-0001')

    assert result.outcome == 'issued'
    assert result.invoice_number == '260100013'
    assert result.internal_id == '62'


def test_parse_list_response_returns_none_when_symvar_not_present():
    result = parse_list_response(_LIST_RESPONSE_FOUND, 'TRK-2026-NO-MATCH')

    assert result is None


def test_parse_list_response_returns_none_when_empty():
    assert parse_list_response(_LIST_RESPONSE_EMPTY, 'TRK-2026-0001') is None


def test_parse_list_response_item_level_error_raises_protocol_error():
    with pytest.raises(PohodaProtocolError):
        parse_list_response(_LIST_RESPONSE_REJECTED, 'TRK-2026-0001')
