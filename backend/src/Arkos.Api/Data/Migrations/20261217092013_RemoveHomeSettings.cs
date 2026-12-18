using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Arkos.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RemoveHomeSettings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "HomeSettings");

            // The texts of what the homepage no longer has: the buttons, two cards, the lines under the titles, the cards' own names, and the description for search engines.
            migrationBuilder.Sql("""
                DELETE FROM "ChangedTexts"
                WHERE "Key" LIKE 'what.%' OR "Key" LIKE 'page.%' OR "Key" LIKE 'card.%' OR "Key" IN ('hero.primary', 'hero.secondary', 'explore.title', 'site.description');
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "HomeSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false),
                    PrimaryTarget = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    SecondaryTarget = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    ShowPrimary = table.Column<bool>(type: "boolean", nullable: false),
                    ShowSecondary = table.Column<bool>(type: "boolean", nullable: false),
                    ShowText = table.Column<bool>(type: "boolean", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HomeSettings", x => x.Id);
                });
        }
    }
}
