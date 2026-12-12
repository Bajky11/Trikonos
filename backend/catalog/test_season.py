import pytest
from rest_framework.test import APIClient

from .models import Motif
from .test_garment_offer import admin_api

pytestmark = pytest.mark.django_db


@pytest.fixture
def other_motif(category):
    return Motif.objects.create(name='Sob', slug='sob', price=49900, category=category)


def test_admin_creates_season_with_ordered_motifs_and_activates_it(admin_api, motif, other_motif):
    assert APIClient().post('/api/v1/admin/seasons', {'name': 'Vánoce'}, format='json').status_code in (401, 403)
    created = admin_api.post(
        '/api/v1/admin/seasons',
        {
            'name': 'Vánoce',
            'tagline': 'Trocha hor. Trocha kouzla.',
            'ctaLabel': 'Vánoční motivy',
            'isActive': True,
            'motifIds': [str(other_motif.pk), str(motif.pk)],
        },
        format='json',
    )
    assert created.status_code == 201
    body = created.json()
    assert body['isActive'] is True
    assert [item['id'] for item in body['motifs']] == [str(other_motif.pk), str(motif.pk)]

    listed = admin_api.get('/api/v1/admin/seasons').json()
    assert [item['isActive'] for item in listed] == [True]
    assert listed[0]['motifCount'] == 2

    public = APIClient().get('/api/v1/catalog/season')
    assert public.status_code == 200
    public_body = public.json()
    assert public_body['name'] == 'Vánoce'
    assert [item['id'] for item in public_body['motifs']] == [str(other_motif.pk), str(motif.pk)]


def test_activating_a_season_deactivates_the_previous_one(admin_api, motif):
    first = admin_api.post('/api/v1/admin/seasons', {'name': 'Vánoce', 'isActive': True}, format='json').json()
    second = admin_api.post('/api/v1/admin/seasons', {'name': 'Velikonoce', 'isActive': True}, format='json').json()
    assert admin_api.get(f"/api/v1/admin/seasons/{first['id']}").json()['isActive'] is False
    assert admin_api.get(f"/api/v1/admin/seasons/{second['id']}").json()['isActive'] is True

    public = APIClient().get('/api/v1/catalog/season')
    assert public.json()['name'] == 'Velikonoce'

    admin_api.patch(f"/api/v1/admin/seasons/{first['id']}", {'isActive': True}, format='json')
    assert admin_api.get(f"/api/v1/admin/seasons/{second['id']}").json()['isActive'] is False
    assert APIClient().get('/api/v1/catalog/season').json()['name'] == 'Vánoce'


def test_public_endpoint_hides_inactive_motifs_and_404s_without_an_active_season(admin_api, motif, other_motif):
    other_motif.is_active = False
    other_motif.save(update_fields=['is_active'])
    season = admin_api.post(
        '/api/v1/admin/seasons',
        {'name': 'Vánoce', 'isActive': True, 'motifIds': [str(other_motif.pk), str(motif.pk)]},
        format='json',
    ).json()

    public_body = APIClient().get('/api/v1/catalog/season').json()
    assert [item['id'] for item in public_body['motifs']] == [str(motif.pk)]

    admin_api.patch(f"/api/v1/admin/seasons/{season['id']}", {'isActive': False}, format='json')
    assert APIClient().get('/api/v1/catalog/season').status_code == 404


def test_updating_motif_ids_replaces_the_whole_selection_and_reorders(admin_api, motif, other_motif):
    season = admin_api.post(
        '/api/v1/admin/seasons', {'name': 'Vánoce', 'motifIds': [str(motif.pk)]}, format='json',
    ).json()
    updated = admin_api.patch(
        f"/api/v1/admin/seasons/{season['id']}",
        {'motifIds': [str(other_motif.pk)]},
        format='json',
    )
    assert [item['id'] for item in updated.json()['motifs']] == [str(other_motif.pk)]

    kept = admin_api.patch(f"/api/v1/admin/seasons/{season['id']}", {'tagline': 'Nový text'}, format='json')
    assert [item['id'] for item in kept.json()['motifs']] == [str(other_motif.pk)]


def test_background_color_defaults_and_validates_hex_format(admin_api, motif):
    created = admin_api.post('/api/v1/admin/seasons', {'name': 'Vánoce'}, format='json')
    assert created.json()['backgroundColor'] == '#B92D25'

    invalid = admin_api.patch(
        f"/api/v1/admin/seasons/{created.json()['id']}",
        {'backgroundColor': 'red'},
        format='json',
    )
    assert invalid.status_code == 400

    updated = admin_api.patch(
        f"/api/v1/admin/seasons/{created.json()['id']}",
        {'backgroundColor': '#2e7d32', 'isActive': True},
        format='json',
    )
    assert updated.json()['backgroundColor'] == '#2E7D32'
    assert APIClient().get('/api/v1/catalog/season').json()['backgroundColor'] == '#2E7D32'


def test_motifs_can_be_filtered_by_season_id_for_a_short_banner_link(admin_api, motif, other_motif):
    season = admin_api.post(
        '/api/v1/admin/seasons',
        {'name': 'Vánoce', 'motifIds': [str(other_motif.pk), str(motif.pk)]},
        format='json',
    ).json()

    filtered = APIClient().get(f"/api/v1/motifs?season={season['id']}")
    assert {item['id'] for item in filtered.json()['results']} == {str(other_motif.pk), str(motif.pk)}

    other_season = admin_api.post(
        '/api/v1/admin/seasons', {'name': 'Velikonoce', 'motifIds': [str(motif.pk)]}, format='json',
    ).json()
    only_motif = APIClient().get(f"/api/v1/motifs?season={other_season['id']}")
    assert [item['id'] for item in only_motif.json()['results']] == [str(motif.pk)]


def test_season_motif_ids_must_be_unique_and_destroy_works(admin_api, motif):
    duplicate = admin_api.post(
        '/api/v1/admin/seasons',
        {'name': 'Vánoce', 'motifIds': [str(motif.pk), str(motif.pk)]},
        format='json',
    )
    assert duplicate.status_code == 400

    season = admin_api.post('/api/v1/admin/seasons', {'name': 'Vánoce'}, format='json').json()
    assert admin_api.delete(f"/api/v1/admin/seasons/{season['id']}").status_code == 204
