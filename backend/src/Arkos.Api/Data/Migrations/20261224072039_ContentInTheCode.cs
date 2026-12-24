using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Arkos.Api.Data.Migrations
{
    /// <summary>
    /// The site's texts, contact details and photos are in the code since 1.2.0, so the program no longer knows their tables.
    /// The tables themselves stay on purpose, with everything in them: ChangedTexts, ContactDetails, ContentPages and
    /// Photos. So version 1.1.1 can be put back at any time. A later version removes them.
    /// </summary>
    public partial class ContentInTheCode : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
        }
    }
}
