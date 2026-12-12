from django.db.models import Count
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import status, viewsets
from rest_framework.response import Response

from accounts.permissions import IsAdmin

from .admin_season_serializers import (
    AdminSeasonDetailSerializer,
    AdminSeasonListSerializer,
    AdminSeasonWriteSerializer,
)
from .models import Season

_TAG = ['Admin - sezóny']


@extend_schema_view(
    list=extend_schema(
        tags=_TAG,
        summary='Seznam sezón',
        description='Aktivní sezóna první, pak podle názvu. Obsahuje `motifCount`, ne plný seznam motivů.',
    ),
    retrieve=extend_schema(
        tags=_TAG,
        summary='Detail sezóny',
        description='Plný detail včetně vybraných motivů v pořadí, v jakém se mají zobrazit.',
    ),
    create=extend_schema(
        tags=_TAG,
        summary='Vytvořit sezónu',
        request=AdminSeasonWriteSerializer,
        responses={201: AdminSeasonDetailSerializer},
        description=(
            '`motifIds` je nepovinné pole UUID motivů v pořadí, v jakém se mají '
            'zobrazit na banneru - nejde o vazbu na celou kategorii, aby sezónní '
            'výběr nezasahoval do navigační struktury katalogu. Pošli '
            '`isActive: true` pro okamžité zobrazení na webu - zruší aktivitu '
            'jakékoli jiné sezóny (na webu je vždy nejvýš jedna aktivní).'
        ),
    ),
    partial_update=extend_schema(
        tags=_TAG,
        summary='Upravit sezónu',
        request=AdminSeasonWriteSerializer,
        responses={200: AdminSeasonDetailSerializer},
        description='Pošli `motifIds`, pokud měníš výběr nebo pořadí motivů - jinak se výběr nezmění.',
    ),
    destroy=extend_schema(tags=_TAG, summary='Smazat sezónu'),
)
class AdminSeasonViewSet(viewsets.ModelViewSet):
    """Promo sezóny (Vánoce, Velikonoce...) a jejich ručně vybrané motivy."""
    pagination_class = None
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']
    filter_backends = []
    permission_classes = [IsAdmin]
    queryset = Season.objects.all()

    def get_queryset(self):
        return Season.objects.annotate(motif_count=Count('season_motifs')).order_by('-is_active', 'name')

    def get_serializer_class(self):
        if self.action == 'list':
            return AdminSeasonListSerializer
        if self.action in ('create', 'partial_update', 'update'):
            return AdminSeasonWriteSerializer
        return AdminSeasonDetailSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        season = serializer.save()
        return Response(AdminSeasonDetailSerializer(season).data, status=status.HTTP_201_CREATED)

    def partial_update(self, request, *args, **kwargs):
        season = self.get_object()
        serializer = self.get_serializer(season, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(AdminSeasonDetailSerializer(season).data)
