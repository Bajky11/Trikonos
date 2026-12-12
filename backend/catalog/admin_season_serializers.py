import re

from django.db import transaction
from django.utils.translation import gettext as _
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Motif, Season, SeasonMotif


class AdminSeasonMotifRefSerializer(serializers.ModelSerializer):
    main_image = serializers.SerializerMethodField()

    class Meta:
        model = Motif
        fields = ['id', 'name', 'slug', 'price', 'is_active', 'main_image']

    def get_main_image(self, obj) -> str | None:
        images = obj.images or []
        return images[0]['url'] if images else obj.design_image.url if obj.design_image else None


class AdminSeasonListSerializer(serializers.ModelSerializer):
    motif_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Season
        fields = [
            'id', 'name', 'tagline', 'cta_label', 'background_color', 'is_active',
            'motif_count', 'created_at',
        ]


class AdminSeasonDetailSerializer(serializers.ModelSerializer):
    motifs = serializers.SerializerMethodField()

    class Meta:
        model = Season
        fields = [
            'id', 'name', 'tagline', 'cta_label', 'background_color', 'is_active', 'motifs',
            'created_at', 'updated_at',
        ]

    @extend_schema_field(AdminSeasonMotifRefSerializer(many=True))
    def get_motifs(self, obj):
        season_motifs = obj.season_motifs.select_related('motif').order_by('position')
        return AdminSeasonMotifRefSerializer([item.motif for item in season_motifs], many=True).data


class AdminSeasonWriteSerializer(serializers.ModelSerializer):
    motif_ids = serializers.PrimaryKeyRelatedField(
        source='motifs', queryset=Motif.objects.all(), many=True, required=False, write_only=True,
    )

    class Meta:
        model = Season
        fields = ['name', 'tagline', 'cta_label', 'background_color', 'is_active', 'motif_ids']

    def validate_motif_ids(self, value):
        if len(value) != len(set(value)):
            raise serializers.ValidationError('Motifs must be unique.')
        return value

    def validate_background_color(self, value):
        if not re.fullmatch(r'#[0-9A-Fa-f]{6}', value):
            raise serializers.ValidationError(_('The color must be in #RRGGBB format.'))
        return value.upper()

    @transaction.atomic
    def create(self, validated_data):
        motifs = validated_data.pop('motifs', [])
        if validated_data.get('is_active'):
            Season.objects.filter(is_active=True).update(is_active=False)
        season = Season.objects.create(**validated_data)
        self._save_motifs(season, motifs)
        return season

    @transaction.atomic
    def update(self, instance, validated_data):
        motifs = validated_data.pop('motifs', None)
        if validated_data.get('is_active'):
            Season.objects.filter(is_active=True).exclude(pk=instance.pk).update(is_active=False)
        for field, value in validated_data.items():
            setattr(instance, field, value)
        instance.save()
        if motifs is not None:
            self._save_motifs(instance, motifs)
        return instance

    @staticmethod
    def _save_motifs(season, motifs):
        season.season_motifs.all().delete()
        SeasonMotif.objects.bulk_create([
            SeasonMotif(season=season, motif=motif, position=index)
            for index, motif in enumerate(motifs)
        ])
