using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
#pragma warning disable CA1861 // Runs once, so the array is fine where it is.

namespace Arkos.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class RemoveLanguages : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "LanguageRequests");

            migrationBuilder.DropTable(
                name: "OfferedLanguages");

            // Only the English texts are left, so each key is there once.
            migrationBuilder.Sql("""DELETE FROM "ChangedTexts" WHERE "Language" <> 'en';""");

            migrationBuilder.DropPrimaryKey(
                name: "PK_ChangedTexts",
                table: "ChangedTexts");

            migrationBuilder.DropColumn(
                name: "Language",
                table: "ChangedTexts");

            migrationBuilder.DropColumn(
                name: "English",
                table: "ChangedTexts");

            migrationBuilder.AddPrimaryKey(
                name: "PK_ChangedTexts",
                table: "ChangedTexts",
                column: "Key");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_ChangedTexts",
                table: "ChangedTexts");

            migrationBuilder.AddColumn<string>(
                name: "Language",
                table: "ChangedTexts",
                type: "character varying(3)",
                maxLength: 3,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "English",
                table: "ChangedTexts",
                type: "text",
                nullable: true);

            migrationBuilder.AddPrimaryKey(
                name: "PK_ChangedTexts",
                table: "ChangedTexts",
                columns: new[] { "Language", "Key" });

            migrationBuilder.CreateTable(
                name: "LanguageRequests",
                columns: table => new
                {
                    Day = table.Column<DateOnly>(type: "date", nullable: false),
                    Language = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: false),
                    Country = table.Column<string>(type: "character varying(2)", maxLength: 2, nullable: false),
                    Chosen = table.Column<bool>(type: "boolean", nullable: false),
                    Count = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LanguageRequests", x => new { x.Day, x.Language, x.Country, x.Chosen });
                });

            migrationBuilder.CreateTable(
                name: "OfferedLanguages",
                columns: table => new
                {
                    Code = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_OfferedLanguages", x => x.Code);
                });
        }
    }
}
