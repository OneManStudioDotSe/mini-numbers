package se.onemanstudio.db

import org.jetbrains.exposed.v1.core.Table
import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.javatime.datetime

/**
 * Page views from bots (crawlers and headless browsers), which `/collect` turns away: only how many came to a
 * project in each hour is kept, nothing about the bots themselves. The dashboard shows it as a "Bots" row.
 */
object BotHits : Table("bot_hits") {
    val projectId = javaUUID("project_id").references(Projects.id)
    /** The start of the hour the page views came in */
    val hour = datetime("hour")
    val views = long("views")

    override val primaryKey = PrimaryKey(projectId, hour)
}
