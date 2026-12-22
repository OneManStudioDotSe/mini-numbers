package se.onemanstudio.config

import se.onemanstudio.config.models.*
import java.io.File

/**
 * Configuration loader that reads from environment variables and .env file
 *
 * Loading priority:
 * 1. Environment variables (highest priority)
 * 2. .env file in project root
 * 3. Fail with clear error if required values missing
 */
object ConfigLoader {

    private const val ENV_FILE_PATH = ".env"
    private const val DEFAULT_PORT = 8080
    private const val MAX_PORT = 65535

    /**
     * Check if the first-run setup is needed
     * Returns true if required configuration is missing from all sources
     * (environment variables, system properties, and .env file)
     */
    fun isSetupNeeded(): Boolean {
        // Try to load .env file if it exists (sets system properties)
        try {
            loadDotEnvFile()
        } catch (_: java.io.IOException) {
            // .env loading failed - likely file permission issue or missing file
            // Fall through to check other sources as expected
        }

        // Check for required configuration from any source (env vars, system properties, or .env)
        val hasAdminPassword = getEnvOrNull("ADMIN_PASSWORD")?.isNotBlank() == true
        val hasServerSalt = getEnvOrNull("SERVER_SALT")?.isNotBlank() == true

        // Setup is needed if either required field is missing
        return !(hasAdminPassword && hasServerSalt)
    }

    /**
     * Reload configuration from file system
     * Used when configuration is updated (e.g., after the first-run setup completes)
     *
     * This method clears any previously loaded system properties from the .env file
     * and reloads the configuration fresh from the file system.
     *
     * @return Freshly loaded application configuration
     * @throws ConfigurationException if configuration is invalid
     */
    fun reload(): AppConfig {
        forget()
        return load()
    }

    /**
     * Drop the values that were read from `.env` (real environment variables are kept), so the
     * file can be re-read after it changed or was removed.
     */
    fun forget() {
        val envFile = File(ENV_FILE_PATH)
        if (!envFile.exists()) return
        envFile.forEachLine { line ->
            val trimmed = line.trim()
            if (trimmed.isEmpty() || trimmed.startsWith("#")) return@forEachLine

            val separatorIndex = trimmed.indexOf("=")
            if (separatorIndex > 0) {
                val key = trimmed.substring(0, separatorIndex).trim()
                if (System.getenv(key) == null) {
                    System.clearProperty(key)
                }
            }
        }
    }

    /**
     * Load complete application configuration
     * Fails fast with clear error messages if required config is missing
     */
    fun load(): AppConfig {
        // Step 1: Load .env file if exists
        loadDotEnvFile()

        // Step 2: Build configuration from environment
        return AppConfig(
            security = loadSecurityConfig(),
            database = loadDatabaseConfig(),
            server = loadServerConfig(),
            geoip = loadGeoIPConfig(),
            rateLimit = loadRateLimitConfig(),
            privacy = loadPrivacyConfig(),
            email = loadEmailConfig()
        )
    }

    /**
     * The port the server listens on, read before the server starts (also from the .env file,
     * so a port chosen in the first-run setup applies after a restart).
     */
    fun bindPort(): Int {
        try {
            loadDotEnvFile()
        } catch (_: java.io.IOException) {
            // Unreadable .env: fall back to environment variables, as isSetupNeeded() does
        }
        return resolvePort(::getEnvOrNull)
    }

    /**
     * `PORT` (injected by Railway, Render and similar platforms) wins over `SERVER_PORT`; default 8080.
     */
    internal fun resolvePort(lookup: (String) -> String?): Int {
        val (name, value) = listOf("PORT", "SERVER_PORT")
            .firstNotNullOfOrNull { key -> lookup(key)?.takeIf { it.isNotBlank() }?.let { key to it } }
            ?: return DEFAULT_PORT
        val port = value.trim().toIntOrNull()
        if (port == null || port !in 1..MAX_PORT) {
            throw ConfigurationException(
                "Invalid $name: $value\n" +
                "Must be a port number between 1 and $MAX_PORT"
            )
        }
        return port
    }

    /**
     * The storage type the real environment fixes with `DB_TYPE` (Docker Compose sets it), or null. Environment
     * variables win over the .env file the setup page writes, so the page shows this instead of offering a choice.
     */
    fun storageSetByEnvironment(lookup: (String) -> String? = System::getenv): String? =
        lookup("DB_TYPE")?.trim()?.uppercase()?.takeIf { it == "SQLITE" || it == "POSTGRESQL" }

    /** Where [savePrivacyMode] writes. Tests point it at a temporary file so they never touch a real .env. */
    internal var privacyModeFile: File = File(ENV_FILE_PATH)

    /** True when the real environment fixes `PRIVACY_MODE`: it wins over the .env file, so the dashboard cannot change it. */
    fun privacyModeSetByEnvironment(lookup: (String) -> String? = System::getenv): Boolean =
        !lookup("PRIVACY_MODE").isNullOrBlank()

    /**
     * Write `PRIVACY_MODE` into the .env file (replacing its line, or adding one) so the choice survives a restart.
     * The file is written beside itself first and then moved into place.
     */
    fun savePrivacyMode(mode: PrivacyMode, envFile: File = privacyModeFile) {
        val line = "PRIVACY_MODE=${mode.name}"
        val lines = if (envFile.exists()) envFile.readLines() else emptyList()
        val at = lines.indexOfFirst { it.trim().startsWith("PRIVACY_MODE=") }
        val updated = if (at >= 0) lines.toMutableList().also { it[at] = line } else lines + line
        val temp = File(envFile.absoluteFile.parentFile, envFile.name + ".tmp")
        temp.writeText(updated.joinToString("\n", postfix = "\n"))
        temp.setReadable(false, false); temp.setReadable(true, true); temp.setWritable(true, true)
        java.nio.file.Files.move(temp.toPath(), envFile.absoluteFile.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING)
        System.setProperty("PRIVACY_MODE", mode.name)
    }

    /**
     * True when `TRUST_PROXY=true`: the app sits behind a reverse proxy (Caddy, nginx, a hosting
     * platform) and should take the visitor's IP from the X-Forwarded-For header.
     */
    fun trustProxy(): Boolean = getEnvOrNull("TRUST_PROXY")?.trim()?.lowercase() == "true"

    /**
     * Load .env file and set system properties
     * Environment variables take precedence over .env file
     */
    private fun loadDotEnvFile() {
        val envFile = File(ENV_FILE_PATH)
        if (!envFile.exists()) {
            return
        }

        envFile.forEachLine { line ->
            val trimmed = line.trim()

            // Skip empty lines and comments
            if (trimmed.isEmpty() || trimmed.startsWith("#")) {
                return@forEachLine
            }

            // Parse KEY=VALUE format
            val separatorIndex = trimmed.indexOf("=")
            if (separatorIndex > 0) {
                val key = trimmed.substring(0, separatorIndex).trim()
                val value = trimmed.substring(separatorIndex + 1).trim()

                // Environment variables always take precedence.
                // System properties are updated from .env to allow zero-restart config changes.
                if (System.getenv(key) == null) {
                    System.setProperty(key, value)
                }
            }
        }
    }

    /**
     * Get environment variable or null if not set
     */
    private fun getEnvOrNull(key: String): String? {
        return System.getenv(key) ?: System.getProperty(key)
    }

    /**
     * Get environment variable or default value if not set
     */
    private fun getEnvOrDefault(key: String, default: String): String {
        return getEnvOrNull(key) ?: default
    }

    /**
     * Get required environment variable or throw ConfigurationException
     */
    private fun getEnvRequired(key: String): String {
        return getEnvOrNull(key)
            ?: throw ConfigurationException(
                "Required configuration missing: $key\n" +
                "Please set this environment variable or add it to .env file.\n" +
                "See .env.example for configuration template."
            )
    }

    /**
     * Load security configuration
     */
    private fun loadSecurityConfig(): SecurityConfig {
        val adminUsername = getEnvOrDefault("ADMIN_USERNAME", "admin")
        val adminPassword = getEnvRequired("ADMIN_PASSWORD")
        val serverSalt = getEnvRequired("SERVER_SALT")

        // Validate server salt strength
        if (serverSalt.length < 32) {
            throw ConfigurationException(
                "SERVER_SALT must be at least 32 characters long for security.\n" +
                "Current length: ${serverSalt.length}\n" +
                "Generate a strong salt with: openssl rand -hex 64"
            )
        }

        // Parse allowed origins (comma-separated list)
        val originsString = getEnvOrDefault("ALLOWED_ORIGINS", "")
        val allowedOrigins = if (originsString.isBlank()) {
            emptyList()
        } else {
            originsString.split(",")
                .map { it.trim() }
                .filter { it.isNotEmpty() }
        }

        return SecurityConfig(
            adminUsername = adminUsername,
            adminPassword = adminPassword,
            serverSalt = serverSalt,
            allowedOrigins = allowedOrigins,
            metricsToken = getEnvOrNull("METRICS_TOKEN")?.trim()?.takeIf { it.isNotEmpty() }
        )
    }

    /**
     * Load database configuration
     */
    private fun loadDatabaseConfig(): DatabaseConfig {
        val typeString = getEnvOrDefault("DB_TYPE", "SQLITE")
        val type = try {
            DatabaseType.valueOf(typeString.uppercase())
        } catch (_: IllegalArgumentException) {
            throw ConfigurationException(
                "Invalid DB_TYPE: $typeString\n" +
                "Must be SQLITE or POSTGRESQL"
            )
        }

        return when (type) {
            DatabaseType.SQLITE -> DatabaseConfig(
                type = DatabaseType.SQLITE,
                path = getEnvOrDefault("DB_SQLITE_PATH", "./stats.db"),
                host = null,
                port = null,
                name = null,
                username = null,
                password = null
            )
            DatabaseType.POSTGRESQL -> {
                val maxPoolSizeStr = getEnvOrDefault("DB_PG_MAX_POOL_SIZE", "3")
                val maxPoolSize = try {
                    maxPoolSizeStr.toInt()
                } catch (e: NumberFormatException) {
                    throw ConfigurationException(
                        "Invalid DB_PG_MAX_POOL_SIZE: $maxPoolSizeStr\n" +
                        "Must be a positive integer"
                    )
                }

                DatabaseConfig(
                    type = DatabaseType.POSTGRESQL,
                    path = null,
                    host = getEnvOrDefault("DB_PG_HOST", "localhost"),
                    port = getEnvOrDefault("DB_PG_PORT", "5432").toIntOrNull()
                        ?: throw ConfigurationException("Invalid DB_PG_PORT: must be a number"),
                    name = getEnvOrDefault("DB_PG_NAME", "mini_numbers"),
                    username = getEnvOrDefault("DB_PG_USERNAME", "postgres"),
                    password = getEnvRequired("DB_PG_PASSWORD"),
                    maxPoolSize = maxPoolSize
                )
            }
        }
    }

    /**
     * Load server configuration
     */
    private fun loadServerConfig(): ServerConfig {
        val port = resolvePort(::getEnvOrNull)

        val isDevelopment = getEnvOrDefault("KTOR_DEVELOPMENT", "false")
            .lowercase() == "true"

        return ServerConfig(
            port = port,
            isDevelopment = isDevelopment
        )
    }

    /**
     * Load GeoIP configuration
     */
    private fun loadGeoIPConfig(): GeoIPConfig {
        val databasePath = getEnvOrDefault(
            "GEOIP_DATABASE_PATH",
            "src/main/resources/geo/geolite2-city.mmdb"
        )

        return GeoIPConfig(
            databasePath = databasePath
        )
    }

    /**
     * Load rate limiting configuration
     */
    private fun loadRateLimitConfig(): RateLimitConfig {
        val perIpStr = getEnvOrDefault("RATE_LIMIT_PER_IP", "1000")
        val perApiKeyStr = getEnvOrDefault("RATE_LIMIT_PER_API_KEY", "10000")

        val perIp = try {
            perIpStr.toInt()
        } catch (e: NumberFormatException) {
            throw ConfigurationException(
                "Invalid RATE_LIMIT_PER_IP: $perIpStr\n" +
                "Must be a positive integer"
            )
        }

        val perApiKey = try {
            perApiKeyStr.toInt()
        } catch (e: NumberFormatException) {
            throw ConfigurationException(
                "Invalid RATE_LIMIT_PER_API_KEY: $perApiKeyStr\n" +
                "Must be a positive integer"
            )
        }

        if (perIp < 1) {
            throw ConfigurationException("RATE_LIMIT_PER_IP must be at least 1")
        }

        if (perApiKey < 1) {
            throw ConfigurationException("RATE_LIMIT_PER_API_KEY must be at least 1")
        }

        return RateLimitConfig(
            perIpRequestsPerMinute = perIp,
            perApiKeyRequestsPerMinute = perApiKey
        )
    }

    /**
     * Load privacy configuration
     */
    private fun loadPrivacyConfig(): PrivacyConfig {
        val hashRotationHours = getEnvOrDefault("HASH_ROTATION_HOURS", "24").toIntOrNull() ?: 24
        val privacyModeStr = getEnvOrDefault("PRIVACY_MODE", "STANDARD").uppercase()
        val privacyMode = try {
            PrivacyMode.valueOf(privacyModeStr)
        } catch (_: IllegalArgumentException) {
            PrivacyMode.STANDARD
        }
        val dataRetentionDays = getEnvOrDefault("DATA_RETENTION_DAYS", "0").toIntOrNull() ?: 0

        return PrivacyConfig(
            hashRotationHours = hashRotationHours.coerceIn(1, 8760),
            privacyMode = privacyMode,
            dataRetentionDays = dataRetentionDays.coerceAtLeast(0)
        )
    }

    /**
     * Load email/SMTP configuration (optional)
     */
    private fun loadEmailConfig(): EmailConfig {
        return EmailConfig(
            smtpHost = getEnvOrNull("SMTP_HOST"),
            smtpPort = getEnvOrDefault("SMTP_PORT", "587").toIntOrNull() ?: 587,
            smtpUsername = getEnvOrNull("SMTP_USERNAME"),
            smtpPassword = getEnvOrNull("SMTP_PASSWORD"),
            smtpFrom = getEnvOrNull("SMTP_FROM"),
            smtpStartTls = getEnvOrDefault("SMTP_STARTTLS", "true").lowercase() == "true"
        )
    }
}
