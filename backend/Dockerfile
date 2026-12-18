FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Directory.Build.props Directory.Packages.props global.json ./
COPY src/Arkos.Api/Arkos.Api.csproj src/Arkos.Api/packages.lock.json src/Arkos.Api/
RUN dotnet restore src/Arkos.Api --locked-mode
COPY src src
RUN dotnet publish src/Arkos.Api --no-restore -c Release -o /app

# Chiseled: no shell or package manager, and it runs as a non-root user.
# "extra" adds language data, so names in any alphabet are handled properly.
FROM mcr.microsoft.com/dotnet/aspnet:10.0-noble-chiseled-extra
WORKDIR /app
COPY --from=build /app .
ARG ARKOS_VERSION=local
ENV ARKOS_VERSION=$ARKOS_VERSION
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Arkos.Api.dll"]
