import logging

import requests
from django.conf import settings
from django.core.cache import cache
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

logger = logging.getLogger(__name__)
CACHE_KEY = 'instagram:feed'


class InstagramPostSerializer(serializers.Serializer):
    image = serializers.URLField()
    permalink = serializers.URLField()


def fetch_posts(token):
    response = requests.get(
        'https://graph.instagram.com/v25.0/me/media',
        headers={'Authorization': f'Bearer {token}'},
        params={'fields': 'media_type,media_url,thumbnail_url,permalink', 'limit': 10},
        timeout=(3, 5),
    )
    response.raise_for_status()
    posts = []
    for item in response.json()['data'][:10]:
        field = 'thumbnail_url' if item.get('media_type') == 'VIDEO' else 'media_url'
        image = item.get(field) or ''
        link = item.get('permalink') or ''
        if image.startswith('https://') and link.startswith(('https://www.instagram.com/', 'https://instagram.com/')):
            posts.append({'image': image, 'permalink': link})
    return posts


class InstagramFeedView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses=InstagramPostSerializer(many=True))
    def get(self, request):
        token = settings.INSTAGRAM_ACCESS_TOKEN
        if not token:
            return Response([])
        posts = cache.get(CACHE_KEY)
        if posts is None:
            try:
                posts = fetch_posts(token)
            except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError):
                logger.warning('Instagram feed unavailable')
                posts = []
            cache.set(CACHE_KEY, posts, 900 if posts else 60)
        return Response(posts)
