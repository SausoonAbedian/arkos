using System;
using System.Collections.Generic;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Arkos.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class Trackers : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "LeetCodeProblems",
                columns: table => new
                {
                    Slug = table.Column<string>(type: "text", nullable: false),
                    Number = table.Column<int>(type: "integer", nullable: false),
                    Title = table.Column<string>(type: "text", nullable: false),
                    Difficulty = table.Column<string>(type: "character varying(10)", maxLength: 10, nullable: false),
                    LastSolvedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    LastSubmittedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    HistoryUpTo = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LeetCodeProblems", x => x.Slug);
                });

            migrationBuilder.CreateTable(
                name: "LeetCodeTotals",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false),
                    SolvedEasy = table.Column<int>(type: "integer", nullable: false),
                    SolvedMedium = table.Column<int>(type: "integer", nullable: false),
                    SolvedHard = table.Column<int>(type: "integer", nullable: false),
                    AllEasy = table.Column<int>(type: "integer", nullable: false),
                    AllMedium = table.Column<int>(type: "integer", nullable: false),
                    AllHard = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LeetCodeTotals", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "Repositories",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false),
                    Name = table.Column<string>(type: "text", nullable: false),
                    Description = table.Column<string>(type: "text", nullable: true),
                    Address = table.Column<string>(type: "text", nullable: false),
                    Homepage = table.Column<string>(type: "text", nullable: true),
                    Stars = table.Column<int>(type: "integer", nullable: false),
                    Forks = table.Column<int>(type: "integer", nullable: false),
                    IsFork = table.Column<bool>(type: "boolean", nullable: false),
                    IsArchived = table.Column<bool>(type: "boolean", nullable: false),
                    Topics = table.Column<List<string>>(type: "text[]", nullable: false),
                    Languages = table.Column<string>(type: "jsonb", nullable: false),
                    LanguagesAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    PushedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Repositories", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "TrackerSettings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false),
                    GitHubUser = table.Column<string>(type: "text", nullable: true),
                    LeetCodeUser = table.Column<string>(type: "text", nullable: true),
                    IntervalMinutes = table.Column<int>(type: "integer", nullable: false),
                    ProtectedLeetCodeSession = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TrackerSettings", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "TrackerStatuses",
                columns: table => new
                {
                    Kind = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    LastTriedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    UpdatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true),
                    Problem = table.Column<string>(type: "character varying(40)", maxLength: 40, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_TrackerStatuses", x => x.Kind);
                });

            migrationBuilder.CreateTable(
                name: "LeetCodeSubmissions",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false),
                    ProblemSlug = table.Column<string>(type: "text", nullable: false),
                    At = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    Result = table.Column<string>(type: "text", nullable: false),
                    Language = table.Column<string>(type: "text", nullable: true),
                    Runtime = table.Column<string>(type: "text", nullable: true),
                    Memory = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_LeetCodeSubmissions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_LeetCodeSubmissions_LeetCodeProblems_ProblemSlug",
                        column: x => x.ProblemSlug,
                        principalTable: "LeetCodeProblems",
                        principalColumn: "Slug",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_LeetCodeSubmissions_ProblemSlug",
                table: "LeetCodeSubmissions",
                column: "ProblemSlug");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "LeetCodeSubmissions");

            migrationBuilder.DropTable(
                name: "LeetCodeTotals");

            migrationBuilder.DropTable(
                name: "Repositories");

            migrationBuilder.DropTable(
                name: "TrackerSettings");

            migrationBuilder.DropTable(
                name: "TrackerStatuses");

            migrationBuilder.DropTable(
                name: "LeetCodeProblems");
        }
    }
}
