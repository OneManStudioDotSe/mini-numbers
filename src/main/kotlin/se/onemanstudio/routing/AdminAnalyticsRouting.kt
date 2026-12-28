package se.onemanstudio.routing

import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import se.onemanstudio.api.models.ApiError
import se.onemanstudio.api.models.dashboard.ComparisonReport
import se.onemanstudio.api.models.dashboard.PingTestEvent
import se.onemanstudio.api.models.dashboard.PingTestResponse
import se.onemanstudio.api.models.dashboard.RawEvent
import se.onemanstudio.api.models.dashboard.RawEventsResponse
import se.onemanstudio.db.Events
import se.onemanstudio.middleware.QueryCache
import se.onemanstudio.utils.*
import se.onemanstudio.utils.toApiString
import java.time.Duration
import java.time.LocalDateTime

/** The events table's country column */
internal const val MAX_COUNTRY_LENGTH = 100

fun Route.adminAnalyticsRoutes() {
    // Main dashboard report
    get("/projects/{id}/report") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val filter = call.request.queryParameters["filter"] ?: "7d"

        val report = QueryCache.getOrCompute("$id:report:$filter") {
            val (start, end) = getCurrentPeriod(filter)
            generateReport(id, start, end)
        }
        call.respond(report)
    }

    // Comparison report (current vs previous period)
    get("/projects/{id}/report/comparison") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val filter = call.request.queryParameters["filter"] ?: "7d"
        // Filter by: narrow every number to one country, device, browser or operating system
        val dimension = call.request.queryParameters["dimension"]
        val value = call.request.queryParameters["value"]?.take(MAX_COUNTRY_LENGTH)
        val only = reportScope(id, dimension, value)
        val scopeKey = if (only == null) "" else ":$dimension=$value"

        val comparisonReport = QueryCache.getOrCompute("$id:comparison:$filter$scopeKey") {
            val (currentStart, currentEnd) = getCurrentPeriod(filter)
            val (previousStart, previousEnd) = getPreviousPeriod(filter)

            val current = generateReport(id, currentStart, currentEnd, only)
            val previous = generateReport(id, previousStart, previousEnd, only)
            val timeSeries = generateTimeSeries(id, currentStart, currentEnd, filter, only)

            ComparisonReport(
                current = current,
                previous = previous,
                timeSeries = timeSeries,
                filterOptions = only?.let { filterOptions(id, currentStart, currentEnd) }
            )
        }
        call.respond(comparisonReport)
    }

    // One country's regions for the dashboard's drill-down
    get("/projects/{id}/regions") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))
        val country = call.request.queryParameters["country"]?.takeIf { it.isNotBlank() && it.length <= MAX_COUNTRY_LENGTH }
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("country is required (at most $MAX_COUNTRY_LENGTH characters)"))
        val filter = call.request.queryParameters["filter"] ?: "7d"

        val regions = QueryCache.getOrCompute("$id:regions:$filter:$country") {
            val (start, end) = getCurrentPeriod(filter)
            getCountryRegions(id, country, start, end)
        }
        call.respond(regions)
    }

    // Contribution calendar (visitor activity heatmap)
    get("/projects/{id}/calendar") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid or missing project ID"))

        val calendar = QueryCache.getOrCompute("$id:calendar") {
            generateContributionCalendar(id)
        }
        call.respond(calendar)
    }

    // Ping test: has the tracker sent a page view and a heartbeat, and how long ago
    get("/projects/{id}/ping-test") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid project ID"))
        val now = LocalDateTime.now()

        val response = transaction {
            fun newest(type: String) = Events.selectAll()
                .where { (Events.projectId eq id) and (Events.eventType eq type) }
                .orderBy(Events.timestamp, SortOrder.DESC)
                .limit(1)
                .firstOrNull()
                ?.let { row ->
                    PingTestEvent(
                        secondsAgo = Duration.between(row[Events.timestamp], now).seconds.coerceAtLeast(0),
                        path = row[Events.path],
                        browser = row[Events.browser],
                        os = row[Events.os]
                    )
                }
            PingTestResponse(pageview = newest("pageview"), heartbeat = newest("heartbeat"))
        }
        call.respond(response)
    }

    // Raw events viewer with pagination and filtering
    get("/projects/{id}/events") {
        val id = safeParseUUID(call.parameters["id"])
            ?: return@get call.respond(HttpStatusCode.BadRequest,
                ApiError.badRequest("Invalid project ID"))

        val page = (call.request.queryParameters["page"]?.toIntOrNull() ?: 0).coerceAtLeast(0)
        val limit = (call.request.queryParameters["limit"]?.toIntOrNull() ?: 50).coerceIn(1, 10000)
        val filterType = call.request.queryParameters["filter"]
        val sortBy = call.request.queryParameters["sortBy"] ?: "timestamp"
        val sortOrder = call.request.queryParameters["order"] ?: "desc"

        val response = transaction {
            val baseQuery = { Events.selectAll().where {
                if (filterType != null) {
                    (Events.projectId eq id) and (Events.eventType eq filterType)
                } else {
                    Events.projectId eq id
                }
            }}

            val total = baseQuery().count()

            val sortColumn = when(sortBy) {
                "path" -> Events.path
                "country" -> Events.country
                "browser" -> Events.browser
                else -> Events.timestamp
            }

            val order = if (sortOrder == "asc") SortOrder.ASC else SortOrder.DESC

            val results = baseQuery()
                .orderBy(sortColumn, order)
                .limit(limit).offset((page * limit).toLong())
                .map { row ->
                    RawEvent(
                        id = row[Events.id],
                        timestamp = row[Events.timestamp].toApiString(),
                        eventType = row[Events.eventType],
                        eventName = row[Events.eventName],
                        path = row[Events.path],
                        referrer = row[Events.referrer],
                        country = row[Events.country],
                        city = row[Events.city],
                        browser = row[Events.browser],
                        os = row[Events.os],
                        device = row[Events.device],
                        sessionId = row[Events.sessionId],
                        duration = row[Events.duration],
                        utmSource = row[Events.utmSource],
                        utmCampaign = row[Events.utmCampaign],
                        scrollDepth = row[Events.scrollDepth],
                        region = row[Events.region],
                        targetUrl = row[Events.targetUrl],
                        properties = row[Events.properties],
                        latitude = row[Events.latitude],
                        longitude = row[Events.longitude]
                    )
                }

            RawEventsResponse(
                events = results,
                total = total,
                page = page,
                limit = limit
            )
        }

        call.respond(response)
    }
}
