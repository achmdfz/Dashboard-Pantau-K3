"""Add reference_snapshot column to cameras"""

from alembic import op
import sqlalchemy as sa

revision = "0003_camera_reference_snapshot"
down_revision = "0002_camera_roi"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("cameras", sa.Column("reference_snapshot", sa.Text, nullable=True))


def downgrade() -> None:
    op.drop_column("cameras", "reference_snapshot")
