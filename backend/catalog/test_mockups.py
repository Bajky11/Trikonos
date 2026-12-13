from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from .test_garment_offer import admin_api

pytestmark = pytest.mark.django_db


def png(transparent=True):
    image = Image.new('RGBA', (30, 30), (255, 255, 255, 0 if transparent else 255))
    image.paste((255, 255, 255, 255), (5, 5, 25, 25))
    buffer = BytesIO()
    image.save(buffer, format='PNG')
    return SimpleUploadedFile('input.png', buffer.getvalue(), content_type='image/png')


def test_motif_preview_placements(admin_api, motif, print_area):
    path = f'/api/v1/admin/motifs/{motif.pk}'
    placement = {
        'productTypeId': str(print_area.product_type_id), 'printAreaId': str(print_area.pk),
        'scale': 65, 'horizontal': 25, 'vertical': 75,
    }
    data = {'previewPlacements': [placement]}
    response = admin_api.patch(path, data, format='json')
    assert response.status_code == 200, response.json()
    assert admin_api.get(path).json()['previewPlacements'] == [placement]
    assert APIClient().get(f'/api/v1/motifs/{motif.slug}').json()['previewPlacements'] == [placement]
    oversized = {**placement, 'relativeToArea': True, 'horizontal': -12.5, 'vertical': -10, 'scale': 125}
    assert admin_api.patch(path, {'previewPlacements': [oversized]}, format='json').status_code == 200
    assert admin_api.get(path).json()['previewPlacements'] == [oversized]
    assert APIClient().get(f'/api/v1/motifs/{motif.slug}').json()['previewPlacements'] == [oversized]
    for invalid in [[placement, placement], [{**placement, 'scale': 101}],
                    [{**placement, 'printAreaId': str(motif.pk)}], [{}]]:
        assert admin_api.patch(path, {'previewPlacements': invalid}, format='json').status_code == 400
    assert admin_api.patch(path, {'previewPlacements': []}, format='json').status_code == 200
    assert admin_api.get(path).json()['previewPlacements'] == []


def test_design_upload_and_removal(admin_api, motif, settings, tmp_path, django_capture_on_commit_callbacks):
    settings.MEDIA_ROOT = tmp_path
    path = f'/api/v1/admin/motifs/{motif.pk}/design-image'
    assert APIClient().post(path, {'file': png()}, format='multipart').status_code in (401, 403)
    assert admin_api.post(path, {'file': png(False)}, format='multipart').status_code == 400
    assert admin_api.post(path, {'file': png()}, format='multipart').status_code == 204
    detail = APIClient().get(f'/api/v1/motifs/{motif.slug}').json()
    assert '/motif-designs/' in detail['designImageUrl']
    motif.refresh_from_db()
    old_file = motif.design_image.path
    with Image.open(old_file) as saved:
        assert saved.size == (20, 20)
    with django_capture_on_commit_callbacks(execute=True):
        assert admin_api.delete(path).status_code == 204
    assert not list(tmp_path.rglob('*.png'))


def test_garment_mockup_and_scoped_photo(admin_api, motif, product_type, cut, color, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    path = f'/api/v1/admin/garment-mockups/{product_type.pk}?cutId={cut.pk}'
    assert APIClient().put(path, {'file': png()}, format='multipart').status_code in (401, 403)
    assert admin_api.put(path, {'file': png()}, format='multipart').status_code == 204
    public = APIClient()
    options = '/api/v1/catalog/options'
    mockup, = public.get(options).json()['garmentMockups']
    assert mockup['productTypeId'] == str(product_type.pk)
    assert mockup['cutId'] == str(cut.pk)
    assert mockup['printAreaId'] is None
    assert '/garment-mockups/' in mockup['url']
    assert admin_api.delete(path).status_code == 204
    assert not public.get(options).json()['garmentMockups']

    photos = f'/api/v1/admin/motifs/{motif.pk}/images'
    assert admin_api.post(photos, {'file': png(), 'cutId': cut.pk}, format='multipart').status_code == 400
    response = admin_api.post(photos, {
        'file': png(), 'productTypeId': product_type.pk, 'cutId': cut.pk, 'colorId': color.pk,
    }, format='multipart')
    assert response.status_code == 201, response.json()
    photo, = public.get(f'/api/v1/motifs/{motif.slug}').json()['images']
    assert (photo['productTypeId'], photo['cutId'], photo['colorId']) == tuple(map(str, (product_type.pk, cut.pk, color.pk)))


def test_garment_mockup_per_print_area_falls_back_to_generic(admin_api, product_type, cut, print_area, settings, tmp_path):
    """A side-specific mockup coexists with the generic one - the generic
    stays available for any side that doesn't have its own yet.
    """
    settings.MEDIA_ROOT = tmp_path
    generic = f'/api/v1/admin/garment-mockups/{product_type.pk}?cutId={cut.pk}'
    scoped = f'{generic}&printAreaId={print_area.pk}'
    assert admin_api.put(generic, {'file': png()}, format='multipart').status_code == 204
    assert admin_api.put(scoped, {'file': png()}, format='multipart').status_code == 204

    public = APIClient()
    mockups = public.get('/api/v1/catalog/options').json()['garmentMockups']
    assert len(mockups) == 2
    by_area = {item['printAreaId']: item for item in mockups}
    assert set(by_area) == {None, str(print_area.pk)}

    assert admin_api.delete(scoped).status_code == 204
    remaining, = public.get('/api/v1/catalog/options').json()['garmentMockups']
    assert remaining['printAreaId'] is None

    assert admin_api.delete(generic).status_code == 204
    assert not public.get('/api/v1/catalog/options').json()['garmentMockups']


def test_garment_mockup_shared_across_all_cuts_unless_overridden(admin_api, product_type, cut, settings, tmp_path):
    """Uploading without `cutId` makes one mockup apply to every cut of this
    product type; a cut-specific upload overrides just that cut.
    """
    settings.MEDIA_ROOT = tmp_path
    from .models import Cut
    other_cut = Cut.objects.create(name='Dámské')
    shared = f'/api/v1/admin/garment-mockups/{product_type.pk}'
    scoped = f'{shared}?cutId={cut.pk}'
    assert admin_api.put(shared, {'file': png()}, format='multipart').status_code == 204
    assert admin_api.put(scoped, {'file': png()}, format='multipart').status_code == 204

    public = APIClient()
    mockups = public.get('/api/v1/catalog/options').json()['garmentMockups']
    assert len(mockups) == 2
    by_cut = {item['cutId']: item for item in mockups}
    assert set(by_cut) == {None, str(cut.pk)}
    # The other cut (Dámské) still only has the shared/generic mockup available.
    assert other_cut.pk not in by_cut

    assert admin_api.delete(scoped).status_code == 204
    remaining, = public.get('/api/v1/catalog/options').json()['garmentMockups']
    assert remaining['cutId'] is None

    assert admin_api.delete(shared).status_code == 204
    assert not public.get('/api/v1/catalog/options').json()['garmentMockups']
