from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('catalog', '0014_season_background_color')]

    operations = [
        migrations.AddField(
            model_name='motif',
            name='preview_placements',
            field=models.JSONField(default=list, blank=True),
        ),
    ]
