"""Low-level POHODA mServer XML/HTTP plumbing - no Django ORM calls here, so
this module is easy to unit test by mocking `requests`. Orchestration (what
to do with the result, retries, DB bookkeeping) lives in `orders.pohoda`.

XML field names below follow POHODA's publicly documented XML schemas
(invoice.xsd/type.xsd/data.xsd/list.xsd/filter.xsd/print.xsd/response.xsd)
and established third-party integrations, but have NOT been verified
against this client's actual POHODA installation/version - see the "Rizika"
section of the implementation plan. `parse_invoice_response` and
`parse_print_response` raise `PohodaProtocolError` rather than silently
misinterpreting an unexpected response shape, specifically so a schema
mismatch surfaces immediately in testing instead of corrupting invoice data.
"""
import base64
import uuid
from decimal import ROUND_HALF_UP, Decimal
from typing import NamedTuple, Optional
from xml.etree import ElementTree as ET
from xml.etree.ElementTree import ParseError

import requests
from defusedxml import DefusedXmlException
from defusedxml import ElementTree as defused_ET
from django.conf import settings

NS = {
    'dat': 'http://www.stormware.cz/schema/version_2/data.xsd',
    'inv': 'http://www.stormware.cz/schema/version_2/invoice.xsd',
    'typ': 'http://www.stormware.cz/schema/version_2/type.xsd',
    'lst': 'http://www.stormware.cz/schema/version_2/list.xsd',
    'ftr': 'http://www.stormware.cz/schema/version_2/filter.xsd',
    'prn': 'http://www.stormware.cz/schema/version_2/print.xsd',
    'rsp': 'http://www.stormware.cz/schema/version_2/response.xsd',
    'rdc': 'http://www.stormware.cz/schema/version_2/documentresponse.xsd',
}

# Without this, ET.tostring() would serialize `{uri}tag` elements with
# auto-generated ns0:/ns1:/... prefixes instead of the conventional
# dat:/inv:/prn:/... ones used throughout POHODA's own documentation and
# every third-party example - registering them once at import time keeps
# built XML readable and matches what POHODA itself emits.
for _prefix, _uri in NS.items():
    ET.register_namespace(_prefix, _uri)


class PohodaConnectionError(Exception):
    """Network/timeout talking to mServer - outcome is unknown/ambiguous,
    safe to retry (the request may or may not have been processed).
    """


class PohodaProtocolError(Exception):
    """mServer answered, but the response doesn't match the expected shape -
    treated as ambiguous rather than guessed at.
    """


class InvoiceResult(NamedTuple):
    outcome: str  # 'issued' | 'duplicate' | 'rejected'
    invoice_number: str
    internal_id: str
    error_code: str
    error_message: str


def _ns(prefix, tag):
    return f'{{{NS[prefix]}}}{tag}'


def _qn(element, prefix, tag, text=None, **attrib):
    child = ET.SubElement(element, _ns(prefix, tag), attrib)
    if text is not None:
        child.text = str(text)
    return child


def _tostring(root):
    return b"<?xml version='1.0' encoding='utf-8'?>\n" + ET.tostring(root, encoding='utf-8')


def _vat_breakdown(gross_amount):
    """Splits a gross (VAT-inclusive) amount in haléře into (net, vat) using
    the single flat POHODA_VAT_RATE_PERCENT configured for the whole shop -
    there is no per-item VAT rate anywhere in this system (see plan). net+vat
    always reconstructs exactly to gross_amount (vat is the remainder), so
    rounding never drifts the total.
    """
    rate = Decimal(settings.POHODA_VAT_RATE_PERCENT) / Decimal('100')
    gross = Decimal(gross_amount)
    net = int((gross / (Decimal('1') + rate)).to_integral_value(rounding=ROUND_HALF_UP))
    vat = int(gross) - net
    return net, vat


def _address_element(parent, tag, billing):
    address = _qn(parent, 'inv', tag)
    identity = _qn(address, 'typ', 'address')
    if billing.get('company_name'):
        _qn(identity, 'typ', 'company', billing['company_name'])
    _qn(identity, 'typ', 'name', billing.get('full_name', ''))
    if billing.get('ico'):
        _qn(identity, 'typ', 'ico', billing['ico'])
    if billing.get('dic'):
        _qn(identity, 'typ', 'dic', billing['dic'])
    _qn(identity, 'typ', 'street', billing.get('street', ''))
    _qn(identity, 'typ', 'city', billing.get('city', ''))
    _qn(identity, 'typ', 'zip', billing.get('zip', ''))
    country = _qn(identity, 'typ', 'country')
    _qn(country, 'typ', 'ids', billing.get('country', 'CZ'))
    return address


def build_invoice_xml(invoice):
    """`invoice` is a `PohodaInvoice` row - the XML is built entirely from
    its snapshot fields, never from the live Order, so a retry under the
    same request_id is byte-for-byte reproducible.
    """
    request_id = str(invoice.request_id)
    root = ET.Element(_ns('dat', 'dataPack'), {
        'id': request_id,
        'ico': settings.POHODA_ICO,
        'application': settings.POHODA_APPLICATION_NAME,
        'version': '2.0',
        'note': f'Trikonos e-shop, objednávka {invoice.order_number}',
    })
    item = _qn(root, 'dat', 'dataPackItem', id=request_id, version='2.0')
    inv = _qn(item, 'inv', 'invoice', version='2.0')

    header = _qn(inv, 'inv', 'invoiceHeader')
    _qn(header, 'inv', 'invoiceType', 'issuedInvoice')
    if settings.POHODA_NUMBERING_SERIES:
        number = _qn(header, 'inv', 'number')
        _qn(number, 'typ', 'numberingSeries', settings.POHODA_NUMBERING_SERIES)
    _qn(header, 'inv', 'symVar', invoice.order_number)
    _address_element(header, 'partnerIdentity', invoice.billing_snapshot)
    payment = _qn(header, 'inv', 'paymentType')
    _qn(payment, 'typ', 'paymentType', 'draft')
    _qn(header, 'inv', 'text', f'Objednávka {invoice.order_number}')
    if settings.POHODA_PRE_ACCOUNTING:
        accounting = _qn(header, 'inv', 'centre')
        _qn(accounting, 'typ', 'ids', settings.POHODA_PRE_ACCOUNTING)

    detail = _qn(inv, 'inv', 'invoiceDetail')
    net_total = 0
    vat_total = 0
    lines = list(invoice.items_snapshot)
    if invoice.shipping_cost_amount:
        lines = lines + [{'label': 'Doprava', 'unit_price': invoice.shipping_cost_amount, 'quantity': 1}]
    for line in lines:
        gross_line = line['unit_price'] * line['quantity']
        net_line, vat_line = _vat_breakdown(gross_line)
        net_total += net_line
        vat_total += vat_line
        line_item = _qn(detail, 'inv', 'invoiceItem')
        _qn(line_item, 'inv', 'text', line['label'])
        _qn(line_item, 'inv', 'quantity', line['quantity'])
        _qn(line_item, 'inv', 'unit', 'ks')
        # false = "ceny jsou uvedeny bez DPH" (net) - we send a precomputed
        # net/VAT split, so POHODA must not treat the net amount as gross
        # and recompute it (that's what payVAT=true did, producing wrong
        # amounts: live test sent net=82.64/VAT=17.36, got back 68.30/14.34).
        _qn(line_item, 'inv', 'payVAT', 'false')
        _qn(line_item, 'inv', 'rateVAT', settings.POHODA_VAT_RATE_CODE)
        home_currency = _qn(line_item, 'inv', 'homeCurrency')
        unit_net = Decimal(net_line) / Decimal(line['quantity']) if line['quantity'] else Decimal('0')
        _qn(home_currency, 'typ', 'unitPrice', _haler_to_czk(unit_net))
        _qn(home_currency, 'typ', 'price', _haler_to_czk(net_line))
        _qn(home_currency, 'typ', 'priceVAT', _haler_to_czk(vat_line))
        if settings.POHODA_VAT_CLASSIFICATION:
            classification = _qn(line_item, 'inv', 'classificationVAT')
            _qn(classification, 'typ', 'ids', settings.POHODA_VAT_CLASSIFICATION)

    summary = _qn(inv, 'inv', 'invoiceSummary')
    _qn(summary, 'inv', 'roundingDocument', 'math2one')
    summary_currency = _qn(summary, 'inv', 'homeCurrency')
    _qn(summary_currency, 'typ', 'priceNone', '0')
    _qn(summary_currency, 'typ', 'priceLow', '0')
    _qn(summary_currency, 'typ', 'priceLowVAT', '0')
    _qn(summary_currency, 'typ', 'priceHigh', _haler_to_czk(net_total))
    _qn(summary_currency, 'typ', 'priceHighVAT', _haler_to_czk(vat_total))

    return _tostring(root)


def _haler_to_czk(amount):
    """Haléře (int) -> CZK decimal string with 2 places, as POHODA expects
    plain currency amounts (not the smallest-unit integers this shop stores).
    """
    return str((Decimal(amount) / Decimal('100')).quantize(Decimal('0.01')))


def _find(element, path):
    return element.find(path, NS)


def parse_invoice_response(xml_bytes):
    try:
        root = defused_ET.fromstring(xml_bytes)
    except (DefusedXmlException, ParseError, ValueError) as exc:
        raise PohodaProtocolError(f'Unparseable response: {exc}') from exc

    item = _find(root, 'rsp:responsePackItem')
    if item is None:
        # A schema/validation error against the envelope itself (e.g. a
        # missing required attribute) comes back as a top-level error with
        # no responsePackItem at all - surface its note instead of root's.
        raise PohodaProtocolError(f'Response has no rsp:responsePackItem: {root.get("note") or "(no note)"}')

    state = item.get('state')
    if state is None:
        raise PohodaProtocolError('rsp:responsePackItem has no state attribute.')

    if state == 'ok':
        produced = _find(item, './/rdc:producedDetails')
        internal_id = _find(produced, 'rdc:id').text if produced is not None and _find(produced, 'rdc:id') is not None else ''
        number_element = _find(produced, 'rdc:number') if produced is not None else None
        invoice_number = number_element.text if number_element is not None else ''
        return InvoiceResult('issued', invoice_number or '', internal_id or '', '', '')

    # STW-Check-Duplicity catches a resent dataPack/dataPackItem id as a
    # batch-level duplicate (not a per-field business rejection) and reports
    # it structurally via rsp:errorDetail/rsp:recordDuplicity, which already
    # carries the existing invoice's id/number - no need to go looking for
    # it via a separate list query.
    duplicity = _find(item, 'rsp:errorDetail/rsp:recordDuplicity')
    if duplicity is not None:
        return InvoiceResult('issued', duplicity.findtext('rsp:number', '', NS), duplicity.findtext('rsp:id', '', NS), '', '')

    # A per-item rejection is either a bare `note` attribute (schema
    # validation errors) or one or more `rdc:importDetails/rdc:detail`
    # entries (business-rule rejections, e.g. a duplicate symVar) - prefer
    # the first entry actually marked as an error over mere warnings.
    details = item.findall('.//rdc:detail', NS)
    detail = next((d for d in details if d.findtext('rdc:state', '', NS) == 'error'), None) or (details[0] if details else None)
    error_code = detail.findtext('rdc:errno', '', NS) if detail is not None else ''
    detail_note = detail.findtext('rdc:note', '', NS) if detail is not None else ''
    error_message = detail_note or item.get('note') or ''

    if 'duplicit' in error_message.lower():
        return InvoiceResult('duplicate', '', '', error_code, error_message)

    return InvoiceResult('rejected', '', '', error_code, error_message or 'POHODA rejected the invoice import.')


def build_list_query_xml():
    """filterDocsType (the only structured filter available for this
    request) has no symVar field, and POHODA's SQL-like queryFilter
    rejected a plain "SymVar = '...'" condition with an opaque processing
    error (errno 556) against this installation - column naming for that
    filter is apparently installation/version-specific and not worth
    guessing further. Exporting the full issuedInvoice list and matching
    symVar client-side (see parse_list_response) is slower but correct
    regardless of installation.
    """
    request_id = str(uuid.uuid4())
    root = ET.Element(_ns('dat', 'dataPack'), {
        'id': request_id, 'ico': settings.POHODA_ICO,
        'application': settings.POHODA_APPLICATION_NAME, 'version': '2.0',
        'note': 'Trikonos e-shop, dotaz na vystavené faktury',
    })
    item = _qn(root, 'dat', 'dataPackItem', id=request_id, version='2.0')
    request = _qn(item, 'lst', 'listInvoiceRequest', version='2.0', invoiceType='issuedInvoice', invoiceVersion='2.0')
    _qn(request, 'lst', 'requestInvoice')
    return _tostring(root)


def parse_list_response(xml_bytes, order_number):
    """Returns an `InvoiceResult` for the invoice whose symVar matches
    `order_number`, or None if none of the returned invoices match
    (genuinely not found, not an error).

    A schema/validation error can surface either as the whole responsePack
    failing (no rsp:responsePackItem at all) or as an otherwise-ok pack
    whose single item carries state="error" - both must be raised instead
    of silently read as "no invoice found", or a rejected query looks
    identical to a real "doesn't exist yet" during the retry/dedup path in
    `orders.pohoda._attempt_issuance`.
    """
    try:
        root = defused_ET.fromstring(xml_bytes)
    except (DefusedXmlException, ParseError, ValueError) as exc:
        raise PohodaProtocolError(f'Unparseable list response: {exc}') from exc

    item = _find(root, 'rsp:responsePackItem')
    if item is None:
        if root.get('state') == 'error':
            raise PohodaProtocolError(f'List query rejected: {root.get("note") or "(no note)"}')
    elif item.get('state') == 'error':
        raise PohodaProtocolError(f'List query rejected: {item.get("note") or "(no note)"}')

    # Exported records are wrapped in lst:invoice (not inv:invoice, and
    # with no "id" attribute of their own - that's inv:invoiceHeader/inv:id,
    # a child element). The human-readable invoice number lives in
    # inv:number/typ:numberRequested; typ:ids there is just the numbering
    # series prefix (e.g. "2601"), not the full number.
    for invoice in root.findall('.//lst:invoice', NS):
        header = _find(invoice, 'inv:invoiceHeader')
        if header is None or header.findtext('inv:symVar', '', NS) != order_number:
            continue
        internal_id = header.findtext('inv:id', '', NS)
        number_element = _find(header, 'inv:number/typ:numberRequested')
        invoice_number = number_element.text if number_element is not None else ''
        return InvoiceResult('issued', invoice_number or '', internal_id or '', '', '')

    return None


def build_print_request_xml(record_id, report_id):
    """The top-level element is `prn:print`, not `prn:printRequest` - that
    name doesn't exist anywhere in print.xsd and mServer rejected it
    outright ("Neznámá žádost 'prn:printRequest'") rather than with a
    schema-validation error. Its version attribute (`printVerType`) only
    allows "1.0", unrelated to the dataPack's own "2.0". Record selection
    and report/PDF options are nested two levels deeper than assumed:
    record/filter/id (not record/id directly) and report+pdf live under a
    required printerSettings wrapper, not directly under print.
    """
    request_id = str(uuid.uuid4())
    root = ET.Element(_ns('dat', 'dataPack'), {
        'id': request_id, 'ico': settings.POHODA_ICO,
        'application': settings.POHODA_APPLICATION_NAME, 'version': '2.0',
        'note': f'Trikonos e-shop, tisk faktury {record_id}',
    })
    item = _qn(root, 'dat', 'dataPackItem', id=request_id, version='2.0')
    print_el = _qn(item, 'prn', 'print', version='1.0')
    record = _qn(print_el, 'prn', 'record', agenda='vydane_faktury')
    record_filter = _qn(record, 'ftr', 'filter')
    _qn(record_filter, 'ftr', 'id', record_id)
    printer_settings = _qn(print_el, 'prn', 'printerSettings')
    report = _qn(printer_settings, 'prn', 'report')
    _qn(report, 'prn', 'id', report_id)
    pdf = _qn(printer_settings, 'prn', 'pdf')
    _qn(pdf, 'prn', 'fileName', f'{record_id}.pdf')
    # binaryData is a complex element (not a plain boolean) whose only
    # child, responseXml, is what actually asks for the Base64 payload to
    # be embedded in the response instead of just written server-side.
    binary_data = _qn(pdf, 'prn', 'binaryData')
    _qn(binary_data, 'prn', 'responseXml', 'true')
    return _tostring(root)


def parse_print_response(xml_bytes):
    """prn:binaryData only exists in the *request* (print.xsd's printType,
    as the `<prn:pdf><prn:binaryData>true</prn:binaryData></prn:pdf>` flag
    requesting inline data) - printResponseType extends
    rdc:documentResponseType, so the actual PDF bytes come back as
    rdc:printDetails/rdc:attachments/rdc:attachment/rdc:data, same
    documentresponse.xsd shape used for producedDetails on invoice import.
    """
    try:
        root = defused_ET.fromstring(xml_bytes)
    except (DefusedXmlException, ParseError, ValueError) as exc:
        raise PohodaProtocolError(f'Unparseable print response: {exc}') from exc

    item = _find(root, 'rsp:responsePackItem')
    if item is None or item.get('state') == 'error':
        note = (item.get('note') if item is not None else None) or root.get('note') or '(no note)'
        raise PohodaProtocolError(f'Print request rejected: {note}')

    data_element = _find(item, './/rdc:attachment/rdc:data')
    if data_element is None or not data_element.text:
        raise PohodaProtocolError('Print response has no rdc:attachment/rdc:data.')
    try:
        return base64.b64decode(data_element.text)
    except (ValueError, TypeError) as exc:
        raise PohodaProtocolError(f'rdc:attachment/rdc:data is not valid base64: {exc}') from exc


def _post(xml_bytes):
    credentials = f'{settings.POHODA_USERNAME}:{settings.POHODA_PASSWORD}'.encode('utf-8')
    headers = {
        'STW-Authorization': 'Basic ' + base64.b64encode(credentials).decode('ascii'),
        'Content-Type': 'application/xml',
        # Off by default - without it, mServer ignores matching dataPack/
        # dataPackItem ids entirely and happily creates a second invoice on
        # retry (confirmed live: resubmitting the same request_id did not
        # get flagged as a duplicate until this header was added).
        'STW-Check-Duplicity': 'true',
    }
    try:
        response = requests.post(
            settings.POHODA_URL, data=xml_bytes, headers=headers,
            timeout=(settings.POHODA_CONNECT_TIMEOUT, settings.POHODA_READ_TIMEOUT),
        )
        response.raise_for_status()
    except requests.RequestException as exc:
        raise PohodaConnectionError(str(exc)) from exc
    return response.content


def submit_invoice(invoice) -> InvoiceResult:
    return parse_invoice_response(_post(build_invoice_xml(invoice)))


def find_issued_invoice(order_number) -> Optional[InvoiceResult]:
    return parse_list_response(_post(build_list_query_xml()), order_number)


def fetch_invoice_pdf(record_id) -> bytes:
    return parse_print_response(_post(build_print_request_xml(record_id, settings.POHODA_PRINT_REPORT_ID)))
