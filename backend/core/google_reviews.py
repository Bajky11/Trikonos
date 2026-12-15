import logging
from urllib.parse import quote

import requests
from django.conf import settings
from django.utils.decorators import method_decorator
from django.views.decorators.cache import never_cache
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

logger = logging.getLogger(__name__)


class ReviewSerializer(serializers.Serializer):
    author = serializers.CharField()
    profile = serializers.URLField(allow_blank=True)
    rating = serializers.IntegerField(min_value=1, max_value=5)
    text = serializers.CharField()


class ReviewsSerializer(serializers.Serializer):
    reviews = ReviewSerializer(many=True)
    read = serializers.URLField()
    write = serializers.URLField()
    providers = serializers.ListField(child=serializers.CharField())


def fetch_reviews(place_id, key):
    response = requests.get(
        f'https://places.googleapis.com/v1/places/{quote(place_id, safe="")}',
        params={'languageCode': 'cs'},
        headers={
            'X-Goog-Api-Key': key,
            'X-Goog-FieldMask': 'reviews,googleMapsLinks,attributions',
        },
        timeout=(3, 5),
        allow_redirects=False,
    )
    response.raise_for_status()
    place = response.json()
    links = place.get('googleMapsLinks', {})
    reviews = []
    for review in place.get('reviews', []):
        author = review.get('authorAttribution', {})
        text = review.get('originalText', {}).get('text')
        if text and author.get('displayName') and review.get('rating') in range(1, 6):
            reviews.append({
                'author': author['displayName'],
                'profile': author.get('uri', ''),
                'rating': review['rating'],
                'text': text,
            })
    return {
        'reviews': reviews[:3],
        'read': links.get('reviewsUri') or f'https://search.google.com/local/reviews?placeid={place_id}',
        'write': links.get('writeAReviewUri') or f'https://search.google.com/local/writereview?placeid={place_id}',
        'providers': [a['provider'] for a in place.get('attributions', []) if a.get('provider')],
    }


@method_decorator(never_cache, name='dispatch')
class GoogleReviewsView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_scope = 'public-read'

    @extend_schema(responses={200: ReviewsSerializer, 204: None})
    def get(self, request):
        key = settings.GOOGLE_PLACES_API_KEY
        place_id = settings.GOOGLE_PLACE_ID
        if key and place_id:
            try:
                return Response(fetch_reviews(place_id, key))
            except (requests.RequestException, ValueError, TypeError, AttributeError):
                logger.warning('Google Places reviews unavailable')
        return Response(status=204)
