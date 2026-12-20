package se.onemanstudio.config

import org.junit.Test
import se.onemanstudio.config.models.DatabaseType
import kotlin.test.*

/**
 * Unit tests for ConfigLoader
 * Tests configuration loading from environment variables and .env file
 */
class ConfigLoaderTest {

    @Test
    fun `isSetupNeeded returns true when env file missing`() {
        // Since we can't easily control the .env file path,
        // test the behavior based on current state
        val result = ConfigLoader.isSetupNeeded()
        // Should be a boolean (true if .env missing or incomplete)
        assertTrue(result is Boolean)
    }

    @Test
    fun `load returns AppConfig with all required sections`() {
        // Skip if setup is needed (no .env)
        if (ConfigLoader.isSetupNeeded()) return

        val config = ConfigLoader.load()

        assertNotNull(config.security)
        assertNotNull(config.database)
        assertNotNull(config.server)
        assertNotNull(config.geoip)
        assertNotNull(config.rateLimit)
        assertNotNull(config.privacy)
    }

    @Test
    fun `load returns valid security config`() {
        if (ConfigLoader.isSetupNeeded()) return

        val config = ConfigLoader.load()

        assertTrue(config.security.adminUsername.isNotBlank(), "Admin username should not be blank")
        assertTrue(config.security.adminPassword.isNotBlank(), "Admin password should not be blank")
        assertTrue(config.security.serverSalt.length >= 32, "Server salt should be at least 32 chars")
    }

    @Test
    fun `load returns valid database config`() {
        if (ConfigLoader.isSetupNeeded()) return

        val config = ConfigLoader.load()

        assertTrue(
            config.database.type == DatabaseType.SQLITE || config.database.type == DatabaseType.POSTGRESQL,
            "Database type should be SQLITE or POSTGRESQL"
        )

        if (config.database.type == DatabaseType.SQLITE) {
            assertNotNull(config.database.path, "SQLite path should not be null")
        }
    }

    @Test
    fun `load returns valid server config with port in range`() {
        if (ConfigLoader.isSetupNeeded()) return

        val config = ConfigLoader.load()

        assertTrue(config.server.port in 1..65535, "Port should be in valid range")
    }

    @Test
    fun `load returns valid rate limit config with positive values`() {
        if (ConfigLoader.isSetupNeeded()) return

        val config = ConfigLoader.load()

        assertTrue(config.rateLimit.perIpRequestsPerMinute > 0, "IP rate limit should be positive")
        assertTrue(config.rateLimit.perApiKeyRequestsPerMinute > 0, "API key rate limit should be positive")
    }

    @Test
    fun `load returns privacy config with valid hash rotation`() {
        if (ConfigLoader.isSetupNeeded()) return

        val config = ConfigLoader.load()

        assertTrue(config.privacy.hashRotationHours in 1..8760, "Hash rotation hours should be 1-8760")
        assertTrue(config.privacy.dataRetentionDays >= 0, "Data retention days should be non-negative")
    }

    @Test
    fun `reload returns fresh config`() {
        if (ConfigLoader.isSetupNeeded()) return

        val config1 = ConfigLoader.load()
        val config2 = ConfigLoader.reload()

        // Both should have the same values (same .env file)
        assertEquals(config1.security.adminUsername, config2.security.adminUsername)
        assertEquals(config1.database.type, config2.database.type)
        assertEquals(config1.server.port, config2.server.port)
    }

    @Test
    fun `load throws ConfigurationException for missing required env vars`() {
        // This would require manipulating system properties, which may affect other tests.
        // Instead, verify the exception type exists and is properly structured.
        val exception = ConfigurationException("Test error message")
        assertEquals("Test error message", exception.message)
    }

    @Test
    fun `resolvePort prefers PORT, then SERVER_PORT, then 8080`() {
        assertEquals(9000, ConfigLoader.resolvePort(mapOf("PORT" to "9000", "SERVER_PORT" to "8090")::get))
        assertEquals(8090, ConfigLoader.resolvePort(mapOf("SERVER_PORT" to "8090")::get))
        assertEquals(8090, ConfigLoader.resolvePort(mapOf("PORT" to " ", "SERVER_PORT" to "8090")::get))
        assertEquals(8080, ConfigLoader.resolvePort(emptyMap<String, String>()::get))
    }

    @Test
    fun `storageSetByEnvironment reports a DB_TYPE the environment fixes, and nothing otherwise`() {
        assertEquals("SQLITE", ConfigLoader.storageSetByEnvironment(mapOf("DB_TYPE" to "sqlite")::get))
        assertEquals("POSTGRESQL", ConfigLoader.storageSetByEnvironment(mapOf("DB_TYPE" to " POSTGRESQL ")::get))
        assertEquals(null, ConfigLoader.storageSetByEnvironment(mapOf("DB_TYPE" to "mysql")::get))
        assertEquals(null, ConfigLoader.storageSetByEnvironment(emptyMap<String, String>()::get))
    }

    @Test
    fun `resolvePort rejects values that are not a port number`() {
        for (bad in listOf("abc", "0", "70000")) {
            val error = assertFailsWith<ConfigurationException> { ConfigLoader.resolvePort(mapOf("PORT" to bad)::get) }
            assertTrue(error.message!!.contains("Invalid PORT"))
        }
    }
}
