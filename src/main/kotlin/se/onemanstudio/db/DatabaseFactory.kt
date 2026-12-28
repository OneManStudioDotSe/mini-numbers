package se.onemanstudio.db

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import org.slf4j.LoggerFactory
import se.onemanstudio.config.models.DatabaseConfig
import se.onemanstudio.config.models.DatabaseType

/**
 * Database lifecycle manager — connects, migrates, and tears down the database.
 *
 * Supports two backends selected by the `DB_TYPE` environment variable:
 * - **SQLite** — single-file, zero-config, ideal for small/medium deployments.
 *   Connected directly via JDBC (no connection pool needed).
 * - **PostgreSQL** — production-grade with HikariCP connection pooling,
 *   repeatable-read isolation, and configurable pool size.
 *
 * On [init], Exposed's `SchemaUtils.createMissingTablesAndColumns` is called
 * which handles both initial table creation and forward-compatible schema
 * evolution (new columns are added automatically without data loss).
 *
 * [close] cleanly shuts down the HikariCP pool (PostgreSQL) or is a no-op
 * (SQLite). It is safe to call multiple times.
 */
object DatabaseFactory {
    private val logger = LoggerFactory.getLogger(DatabaseFactory::class.java)

    // Store data source for cleanup on shutdown
    private var dataSource: HikariDataSource? = null

    /**
     * Initialize database connection and create schema
     * Automatically seeds demo data if database is empty
     *
     * @param config Database configuration from environment
     */
    fun init(config: DatabaseConfig) {
        // Close existing connection if reinitializing
        close()

        val database = when (config.type) {
            DatabaseType.SQLITE -> {
                // SQLite connection (simple, file-based)
                Database.connect(
                    url = "jdbc:sqlite:${config.path}",
                    driver = "org.sqlite.JDBC",
                    setupConnection = { connection ->
                        connection.createStatement().use {
                            it.execute("PRAGMA foreign_keys = ON")   // REFERENCES are ignored unless each connection asks
                            it.execute("PRAGMA journal_mode = WAL")  // readers no longer block the writer (sticks to the file)
                            it.execute("PRAGMA busy_timeout = 5000") // wait for a lock instead of failing at once
                        }
                    }
                )
            }
            DatabaseType.POSTGRESQL -> {
                // PostgreSQL connection (production-ready with connection pooling)
                val hikariDataSource = createHikariDataSource(config)
                dataSource = hikariDataSource
                Database.connect(hikariDataSource)
            }
        }

        transaction(database) {
            // Create tables and add any missing columns (supports schema evolution)
            SchemaUtils.createMissingTablesAndColumns(
                Projects, Events, ConversionGoals, Funnels, FunnelSteps, Segments, RefreshTokens, Users, EmailReports,
                Annotations, BotHits
            )
            dropRemovedTables()
        }
    }

    /**
     * Webhooks were removed in 1.7.0. Their tables point at projects, so rows left in them would stop a project from
     * being deleted: drop them (deliveries first, they point at webhooks).
     */
    internal fun JdbcTransaction.dropRemovedTables() {
        exec("DROP TABLE IF EXISTS webhook_deliveries")
        exec("DROP TABLE IF EXISTS webhooks")
    }

    /**
     * Reset database: delete all data
     * WARNING: This is destructive and cannot be undone!
     *
     * @param config Database configuration (not used but kept for consistency)
     */
    /** A cheap round trip to the database; false when it cannot be reached. */
    fun probe(): Boolean = try {
        transaction { exec("SELECT 1") { it.next() } == true }
    } catch (@Suppress("TooGenericExceptionCaught", "SwallowedException") e: Exception) {
        false
    }

    fun reset() {
        transaction {
            // Children first: foreign keys are enforced on both databases
            EmailReports.deleteAll()
            Annotations.deleteAll()
            FunnelSteps.deleteAll()
            Funnels.deleteAll()
            ConversionGoals.deleteAll()
            Segments.deleteAll()
            Events.deleteAll()
            BotHits.deleteAll()
            Projects.deleteAll()
        }
    }

    /**
     * Create HikariCP connection pool for PostgreSQL
     * Provides connection pooling, health checks, and optimal performance
     *
     * @param config Database configuration with PostgreSQL settings
     * @return Configured HikariDataSource
     */
    private fun createHikariDataSource(config: DatabaseConfig): HikariDataSource {
        return HikariDataSource(HikariConfig().apply {
            driverClassName = "org.postgresql.Driver"
            jdbcUrl = "jdbc:postgresql://${config.host}:${config.port}/${config.name}"
            username = config.username
            password = config.password
            maximumPoolSize = config.maxPoolSize
            isAutoCommit = false
            transactionIsolation = "TRANSACTION_REPEATABLE_READ"
            validate()
        })
    }

    /**
     * Close database connection pool and release resources
     * Safe to call multiple times
     */
    fun close() {
        try {
            dataSource?.close()
            dataSource = null
        } catch (@Suppress("TooGenericExceptionCaught") e: Exception) {
            // Log error but don't throw - shutdown should continue
            logger.error("Error closing database connection: ${e.message}", e)
        }
    }
}
