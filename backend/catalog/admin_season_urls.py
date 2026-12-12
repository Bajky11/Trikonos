from rest_framework.routers import DefaultRouter

from .admin_season_views import AdminSeasonViewSet

router = DefaultRouter(trailing_slash=False)
router.register('seasons', AdminSeasonViewSet, basename='admin-season')

urlpatterns = router.urls
