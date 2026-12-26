from app.config import get_settings
from app.repositories.database import Database
from app.repositories.listings import ListingRepository
from app.services.providers.base import ListingProvider
from app.services.providers.demo import DemoProvider
from app.services.providers.imported import ImportedProvider
from app.services.providers.rentcast import rentcast_provider
from app.services.routing import get_router


def get_repository() -> ListingRepository:
    return ListingRepository(Database(get_settings().database_path))


def get_listing_provider() -> ListingProvider:
    """The single active source. There is no fallback from one source to another."""
    settings = get_settings()
    if settings.listing_mode == "demo":
        return DemoProvider()
    if settings.listing_mode == "rentcast":
        return rentcast_provider(
            settings.rentcast_api_key,
            settings.rentcast_database_path,
            settings.rentcast_monthly_limit,
            get_router(),
        )
    return ImportedProvider(get_repository(), get_router())
