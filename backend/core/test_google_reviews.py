from unittest.mock import patch

import requests
from django.test import override_settings
from django.urls import reverse


@patch('core.google_reviews.requests.get')
@override_settings(GOOGLE_PLACES_API_KEY='')
def test_disabled(get, client):
    assert client.get(reverse('google-reviews')).status_code == 204
    get.assert_not_called()


@patch('core.google_reviews.requests.get')
@override_settings(GOOGLE_PLACES_API_KEY='secret-test', GOOGLE_PLACE_ID='place')
def test_reviews(get, client):
    get.return_value.json.return_value = {
        'googleMapsLinks': {'reviewsUri': 'https://google.com/read', 'writeAReviewUri': 'https://google.com/write'},
        'reviews': [{'rating': 5}] + [
            {'authorAttribution': {'displayName': 'Eva', 'uri': 'https://google.com/author'},
             'rating': rating, 'originalText': {'text': 'Tričko'}}
            for rating in [3, 5, 4, 1]
        ],
    }
    response = client.get(reverse('google-reviews'))
    assert 'no-store' in response['Cache-Control']
    assert b'secret-test' not in response.content
    assert [r['rating'] for r in response.json()['reviews']] == [3, 5, 4]
    assert response.json()['write'] == 'https://google.com/write'
    assert response.json()['read'] == 'https://google.com/read'


@patch('core.google_reviews.requests.get', side_effect=requests.Timeout)
@override_settings(GOOGLE_PLACES_API_KEY='secret-test', GOOGLE_PLACE_ID='place')
def test_timeout(get, client):
    assert client.get(reverse('google-reviews')).status_code == 204
