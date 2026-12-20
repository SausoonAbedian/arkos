using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
#pragma warning disable CA1861 // Runs once, so the array is fine where it is.

namespace Arkos.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class VisitHours : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_VisitCounts",
                table: "VisitCounts");

            // Every row that is there keeps its day and its count, and says that it has no hour (VisitCount.NoHour).
            migrationBuilder.AddColumn<short>(
                name: "Hour",
                table: "VisitCounts",
                type: "smallint",
                nullable: false,
                defaultValue: (short)-1);

            // New rows always say their hour.
            migrationBuilder.Sql("""ALTER TABLE "VisitCounts" ALTER COLUMN "Hour" DROP DEFAULT;""");

            migrationBuilder.AddPrimaryKey(
                name: "PK_VisitCounts",
                table: "VisitCounts",
                columns: new[] { "Day", "Hour", "What", "Country", "Device" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_VisitCounts",
                table: "VisitCounts");

            // The way back: the older shape has one row per day, so the hours of a day are added up. No count is lost, only the hours.
            migrationBuilder.Sql(
                """
                CREATE TEMPORARY TABLE "VisitDays" AS
                    SELECT "Day", "What", "Country", "Device", SUM("Count")::integer AS "Count" FROM "VisitCounts" GROUP BY "Day", "What", "Country", "Device";
                DELETE FROM "VisitCounts";
                INSERT INTO "VisitCounts" ("Day", "Hour", "What", "Country", "Device", "Count") SELECT "Day", -1, "What", "Country", "Device", "Count" FROM "VisitDays";
                DROP TABLE "VisitDays";
                """);

            migrationBuilder.DropColumn(
                name: "Hour",
                table: "VisitCounts");

            migrationBuilder.AddPrimaryKey(
                name: "PK_VisitCounts",
                table: "VisitCounts",
                columns: new[] { "Day", "What", "Country", "Device" });
        }
    }
}
