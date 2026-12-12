from django.db import models

from core.models import UUIDModel
from .motif import Motif


class Season(UUIDModel):
    """A homepage promo banner (e.g. "Vánoce") curated from hand-picked
    motifs, not a whole category - categories are navigational (garment
    type), seasons are promotional and cut across them. Only one season is
    shown on the storefront at a time (`is_active`); saving a season with
    `is_active=True` deactivates every other one.
    """
    name = models.CharField(max_length=100)
    tagline = models.CharField(max_length=255, blank=True, default='')
    cta_label = models.CharField(max_length=100, blank=True, default='')
    background_color = models.CharField(max_length=7, default='#B92D25', help_text='Hex, e.g. #B92D25.')
    is_active = models.BooleanField(default=False)
    motifs = models.ManyToManyField(Motif, through='SeasonMotif', related_name='seasons')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'seasons'
        ordering = ['-is_active', 'name']

    def __str__(self):
        return self.name


class SeasonMotif(models.Model):
    season = models.ForeignKey(Season, on_delete=models.CASCADE, related_name='season_motifs')
    motif = models.ForeignKey(Motif, on_delete=models.CASCADE, related_name='season_motifs')
    position = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'season_motifs'
        ordering = ['position']
        constraints = [
            models.UniqueConstraint(fields=['season', 'motif'], name='unique_season_motif'),
        ]
