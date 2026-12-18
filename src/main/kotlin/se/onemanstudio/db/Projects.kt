package se.onemanstudio.db

import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*

/** What a project tracks. The first is the default, and what every project made before 2026-12 became. */
val PROJECT_KINDS = listOf("website", "app")

object Projects : Table("projects") {
    val id = javaUUID("id")
    val name = varchar("name", 100)
    val domain = varchar("domain", 255) // e.g., "mysite.com", or an app's bundle ID (may be empty)
    /** "website" or "app" ([PROJECT_KINDS]). The dashboard words and shows things to fit; nothing is collected differently. */
    val kind = varchar("kind", 10).default(PROJECT_KINDS.first())
    val apiKey = varchar("api_key", 64).uniqueIndex() // The key in the JS script
    /** Whether /widget/... answers for this project's key (widgets lab). Off until an admin turns it on. */
    val widgetsEnabled = bool("widgets_enabled").default(false)

    override val primaryKey = PrimaryKey(id)
}
