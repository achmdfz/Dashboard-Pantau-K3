"""Add ROI polygon columns to cameras"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

revision = "0002_camera_roi"
down_revision = "0001_initial"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("cameras", sa.Column("roi_polygon", JSONB, nullable=True))
    op.add_column(
        "cameras",
        sa.Column("roi_active", sa.Boolean, nullable=False, server_default="false"),
    )
    op.add_column("cameras", sa.Column("roi_frame_width", sa.Integer, nullable=True))
    op.add_column("cameras", sa.Column("roi_frame_height", sa.Integer, nullable=True))


def downgrade() -> None:
    op.drop_column("cameras", "roi_frame_height")
    op.drop_column("cameras", "roi_frame_width")
    op.drop_column("cameras", "roi_active")
    op.drop_column("cameras", "roi_polygon")
