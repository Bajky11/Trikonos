from django.urls import path

from .google_reviews import GoogleReviewsView
from .instagram import InstagramFeedView
from .views import ConfigView, ContactView

urlpatterns = [
    path('google-reviews', GoogleReviewsView.as_view(), name='google-reviews'),
    path('instagram', InstagramFeedView.as_view(), name='instagram'),
    path('config', ConfigView.as_view(), name='config'),
    path('contact', ContactView.as_view(), name='contact'),
]
