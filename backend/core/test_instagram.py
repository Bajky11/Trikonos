from unittest.mock import patch

import requests
from django.test import override_settings
from django.urls import reverse


@patch('core.instagram.requests.get')
@override_settings(INSTAGRAM_ACCESS_TOKEN='')
def test_disabled(get, client):
    assert client.get(reverse('instagram')).json() == []
    get.assert_not_called()


@patch('core.instagram.requests.get')
@override_settings(INSTAGRAM_ACCESS_TOKEN='test-token')
def test_feed(get, client):
    link = 'https://www.instagram.com/p/example/'
    photo = {'media_type': 'CAROUSEL_ALBUM', 'media_url': 'https://cdn/photo', 'permalink': link}
    video = dict(photo, media_type='VIDEO', thumbnail_url='https://cdn/thumb')
    get.return_value.json.return_value = {'data': [video] + [photo] * 11}
    for _ in range(2):
        posts = client.get(reverse('instagram')).json()
        assert len(posts) == 10
        assert posts[0] == {'image': 'https://cdn/thumb', 'permalink': link}
        assert posts[1] == {'image': 'https://cdn/photo', 'permalink': link}
    get.assert_called_once()


@patch('core.instagram.requests.get', side_effect=requests.Timeout)
@override_settings(INSTAGRAM_ACCESS_TOKEN='test-token')
def test_unavailable(get, client):
    assert client.get(reverse('instagram')).json() == []
