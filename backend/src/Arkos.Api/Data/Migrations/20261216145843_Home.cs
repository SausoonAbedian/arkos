using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Arkos.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class Home : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "HomeSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false),
                    ShowText = table.Column<bool>(type: "boolean", nullable: false),
                    ShowPrimary = table.Column<bool>(type: "boolean", nullable: false),
                    PrimaryTarget = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    ShowSecondary = table.Column<bool>(type: "boolean", nullable: false),
                    SecondaryTarget = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_HomeSettings", x => x.Id);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "HomeSettings");
        }
    }
}
