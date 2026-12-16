using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Arkos.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class TranslatedFrom : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "English",
                table: "ChangedTexts",
                type: "text",
                nullable: true);

            // Translations saved until now were written with today's English in view.
            migrationBuilder.Sql(
                """
                UPDATE "ChangedTexts" AS translation SET "English" = english."Text" FROM "ChangedTexts" AS english
                WHERE english."Language" = 'en' AND english."Key" = translation."Key" AND translation."Language" <> 'en'
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "English",
                table: "ChangedTexts");
        }
    }
}
