package se.onemanstudio.db

import org.jetbrains.exposed.v1.core.java.javaUUID
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.javatime.date
import org.jetbrains.exposed.v1.javatime.datetime
import java.time.LocalDateTime

/** A note on a project's views chart: a release, a campaign, an outage, on the day it happened. */
object Annotations : Table("annotations") {
    val id = javaUUID("id")
    val projectId = javaUUID("project_id").references(Projects.id)
    val date = date("date")
    val text = varchar("text", 200)
    val createdAt = datetime("created_at").clientDefault { LocalDateTime.now() }

    override val primaryKey = PrimaryKey(id)

    init {
        index("idx_annotations_project_date", false, projectId, date)
    }
}
