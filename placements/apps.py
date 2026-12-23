from django.apps import AppConfig


class PlacementsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "placements"
    verbose_name = "Placement"

    def ready(self):
        from placements.registry_realtime import install_realtime_broadcaster

        install_realtime_broadcaster()
