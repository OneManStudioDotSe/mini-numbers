/**
 * Core analytics calculation engine.
 *
 * All functions in this file operate on the [Events] table and produce the
 * data structures that the admin dashboard consumes via the `/report` and
 * `/report/comparison` API endpoints. Results are cached by [se.onemanstudio.middleware.QueryCache]
 * at the routing layer (30 s TTL) so these queries are not re-run on
 * every dashboard refresh.
 *
 * ## Key concepts
 * - **Period helpers** ([getCurrentPeriod], [getPreviousPeriod]): convert a
 *   filter string like `"7d"` into two `LocalDateTime` ranges — the
 *   current window and the immediately preceding window of equal length.
 *   The comparison between the two powers the "↑ 12 %" trend indicators.
 *
 * - **Time series** ([generateTimeSeries]): buckets events into hours,
 *   days, or weeks depending on the selected filter and returns a list of
 *   [TimeSeriesPoint] used by the trend line chart on the dashboard.
 *
 * - **Bounce rate** ([calculateBounceRate]): a session is "bounced" if it
 *   contains only one unique page AND has no heartbeat events (meaning the
 *   visitor left within the first heartbeat interval, typically 30 s).
 *
 * - **Full report** ([generateReport]): the heavyweight function that
 *   assembles a [ProjectReport] with 20+ breakdowns (top pages, browsers,
 *   OS, devices, referrers, countries, regions, UTM, scroll depth, session
 *   metrics, outbound links, file downloads, custom events, activity
 *   heatmap, peak-time analysis, and overall conversion rate).
 *
 * - **Heatmap / calendar** ([generateActivityHeatmap],
 *   [generateContributionCalendar]): produce grid data for the 7 × 24
 *   activity heatmap and the GitHub-style 365-day contribution calendar.
 */
package se.onemanstudio.utils

import org.jetbrains.exposed.v1.core.*
import org.jetbrains.exposed.v1.jdbc.*
import org.jetbrains.exposed.v1.jdbc.transactions.transaction
import se.onemanstudio.api.models.StatEntry
import se.onemanstudio.api.models.dashboard.*
import se.onemanstudio.db.BotHits
import se.onemanstudio.db.Events
import se.onemanstudio.db.Projects
import se.onemanstudio.db.forEachRow
import se.onemanstudio.services.UserAgentParser
import java.time.Duration
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit
import java.util.*

/**
 * Get the start and end dates for the current period based on filter
 */
fun getCurrentPeriod(filter: String): Pair<LocalDateTime, LocalDateTime> {
    val end = LocalDateTime.now()
    val start = when(filter) {
        "24h" -> end.minusHours(24)
        "3d" -> end.minusDays(3)
        "7d" -> end.minusDays(7)
        "30d" -> end.minusDays(30)
        "365d" -> end.minusDays(365)
        else -> end.minusDays(7)
    }
    return Pair(start, end)
}

/**
 * Get the start and end dates for the previous period (same duration as current)
 */
fun getPreviousPeriod(filter: String): Pair<LocalDateTime, LocalDateTime> {
    val (currentStart, currentEnd) = getCurrentPeriod(filter)
    val duration = Duration.between(currentStart, currentEnd)
    val previousStart = currentStart.minus(duration)
    return Pair(previousStart, currentStart)
}

/** Rows fetched from the database at a time while a report folds over events, so no event list is held in memory. */
private const val FETCH_ROWS = 1000

/**
 * The condition that narrows a report to one country, device, browser or operating system (the dashboard's
 * Filter by), or null for an unknown dimension or no value. These are stored on every event, so views, visitors
 * and sessions all narrow together; a referrer is stored only on a visit's first page view and is not offered.
 * A website's browser is a whole browser ([browserFamilies]): every label of it the project has stored.
 */
fun reportScope(projectId: UUID, dimension: String?, value: String?): Op<Boolean>? {
    if (value.isNullOrBlank()) return null
    return when (dimension) {
        "country" -> Events.country eq value
        "device" -> Events.device eq value
        "os" -> Events.os eq value
        "browser" -> if (isApp(projectId)) Events.browser eq value else Events.browser inList browserLabels(projectId, value)
        else -> null
    }
}

/** An app's "browser" is its own version and platform ("CornerShop 2.3 · iOS"), a website's a browser. */
private fun isApp(projectId: UUID): Boolean = transaction {
    Projects.select(Projects.kind).where { Projects.id eq projectId }.singleOrNull()?.get(Projects.kind) == "app"
}

/** Every label of one browser the project has stored, such as "Chrome 158", "Chrome 159" and "Chrome Mobile 159". */
private fun browserLabels(projectId: UUID, family: String): List<String> = transaction {
    Events.select(Events.browser)
        .where { (Events.projectId eq projectId) and Events.browser.isNotNull() }
        .withDistinct()
        .mapNotNull { it[Events.browser] }
        .filter { UserAgentParser.browserFamily(it) == family }
}

/**
 * A website's browser list, one row per browser: every version and variant of Chrome is one Chrome row. An app keeps
 * one row per version, which is what its list is for.
 */
private fun browserFamilies(groups: List<StatEntry>): List<StatEntry> = groups
    .groupBy({ UserAgentParser.browserFamily(it.label) }, { it.value })
    .map { (family, views) -> StatEntry(family, views.sum()) }
    .sortedByDescending { it.value }

/**
 * The countries, devices, browsers and operating systems of all traffic in the period, most page views first, under
 * the report's own list names. A narrowed report holds one value of its dimension; Filter by lists these instead.
 */
fun filterOptions(id: UUID, start: LocalDateTime, end: LocalDateTime): Map<String, List<StatEntry>> = transaction {
    val families = !isApp(id)
    mapOf("countries" to Events.country, "devices" to Events.device, "browsers" to Events.browser, "oss" to Events.os)
        .mapValues { (list, column) ->
            val views = column.count()
            val groups = Events.select(column, views)
                .where { inPeriod(id, start, end, null) and (Events.eventType eq "pageview") and column.isNotNull() }
                .groupBy(column)
                .orderBy(views, SortOrder.DESC)
                .map { StatEntry(it[column].toString(), it[views]) }
            (if (list == "browsers" && families) browserFamilies(groups) else groups).take(TOP_ROWS)
        }
}

private fun inPeriod(id: UUID, start: LocalDateTime, end: LocalDateTime, only: Op<Boolean>?): Op<Boolean> {
    val period = (Events.projectId eq id) and (Events.timestamp greaterEq start) and (Events.timestamp lessEq end)
    return if (only == null) period else period and only
}

/**
 * Generate time series data points for trend visualization
 */
fun generateTimeSeries(
    id: UUID,
    start: LocalDateTime,
    end: LocalDateTime,
    filter: String,
    only: Op<Boolean>? = null
): List<TimeSeriesPoint> {
    val granularity = when(filter) {
        "24h" -> "hour"
        "3d", "7d" -> "day"
        "30d", "365d" -> "week"
        else -> "day"
    }

    return transaction {
        // One pass over two columns: a count and the visitors seen per bucket
        val buckets = HashMap<LocalDateTime, Pair<LongArray, HashSet<String>>>()
        Events.select(Events.timestamp, Events.visitorHash)
            .where { inPeriod(id, start, end, only) and (Events.eventType eq "pageview") }
            .fetchSize(FETCH_ROWS)
            .forEachRow { event ->
                val timestamp = event[Events.timestamp]
                val bucket = when (granularity) {
                    "hour" -> timestamp.truncatedTo(ChronoUnit.HOURS)
                    "week" -> {
                        // Get the start of the week (Monday)
                        val dayOfWeek = timestamp.dayOfWeek.value
                        val daysToSubtract = if (dayOfWeek == 7) 6 else dayOfWeek - 1
                        timestamp.toLocalDate().minusDays(daysToSubtract.toLong()).atStartOfDay()
                    }

                    else -> timestamp.toLocalDate().atStartOfDay()
                }
                val (views, visitors) = buckets.getOrPut(bucket) { LongArray(1) to HashSet() }
                views[0]++
                visitors.add(event[Events.visitorHash])
            }

        buckets.map { (timestamp, counts) ->
            TimeSeriesPoint(
                timestamp = timestamp.toString(),
                views = counts.first[0],
                uniqueVisitors = counts.second.size.toLong()
            )
        }.sortedBy { it.timestamp }
    }
}


/** How many rows a breakdown shows before the rest is folded into [OTHER_LABEL]. */
private const val TOP_ROWS = 10

/** Label of the row that sums what a breakdown's top rows leave out. */
const val OTHER_LABEL = "Other"

/** The first [TOP_ROWS] of a list sorted most first, plus one [OTHER_LABEL] row for the rest, so shares add up to the whole. */
internal fun topWithOther(groups: List<StatEntry>): List<StatEntry> {
    val rest = groups.drop(TOP_ROWS).sumOf { it.value }
    return if (rest > 0) groups.take(TOP_ROWS) + StatEntry(OTHER_LABEL, rest) else groups.take(TOP_ROWS)
}

/** What a report needs to know about one session, gathered while passing over its events once. */
private class SessionSummary(firstEvent: LocalDateTime, val firstPath: String) {
    var first = firstEvent
    var last = firstEvent
    var severalPaths = false
    var heartbeat = false
    var custom = false
    var entryAt: LocalDateTime? = null
    var entryPath: String? = null
    var exitAt: LocalDateTime? = null
    var exitPath: String? = null

    fun add(type: String, path: String, at: LocalDateTime) {
        if (at < first) first = at
        if (at > last) last = at
        if (path != firstPath) severalPaths = true
        when (type) {
            "heartbeat" -> heartbeat = true
            "custom" -> custom = true
            "pageview" -> {
                if (entryAt.let { it == null || at < it }) { entryAt = at; entryPath = path }
                if (exitAt.let { it == null || at > it }) { exitAt = at; exitPath = path }
            }
        }
    }

    /** Seconds from the session's first event to its last: 0 for a single event, whatever the tracker's heartbeat interval. */
    val seconds: Long get() = Duration.between(first, last).seconds

    /** One page and no heartbeat: the visitor left within the first heartbeat interval. */
    val bounced: Boolean get() = !severalPaths && !heartbeat
}

/** What a report needs from all the sessions of a period, added up one finished session at a time. */
private class SessionTotals {
    var count = 0L
    var bounced = 0L
    var converted = 0L
    var seconds = 0L
    val entryPages = HashMap<String, Long>()
    val exitPages = HashMap<String, Long>()

    fun add(session: SessionSummary) {
        count++
        if (session.bounced) bounced++
        if (session.custom) converted++
        seconds += session.seconds
        session.entryPath?.let { entryPages.merge(it, 1L, Long::plus) }
        session.exitPath?.let { exitPages.merge(it, 1L, Long::plus) }
    }

    val bounceRate: Double get() = if (count == 0L) 0.0 else bounced * 100.0 / count
    val averageSeconds: Double get() = if (count == 0L) 0.0 else seconds.toDouble() / count
}

/**
 * The session totals of the events that match [where]. Reads four columns a batch at a time, in session order,
 * so only the session being read is held: memory does not grow with the number of sessions.
 * Must be called within an existing transaction.
 */
private fun summarizeSessions(where: Op<Boolean>): SessionTotals {
    val totals = SessionTotals()
    var openId: String? = null
    var open: SessionSummary? = null
    Events.select(Events.sessionId, Events.eventType, Events.path, Events.timestamp)
        .where { where }
        .orderBy(Events.sessionId)
        .fetchSize(FETCH_ROWS)
        .forEachRow { event ->
            val id = event[Events.sessionId]
            val at = event[Events.timestamp]
            val path = event[Events.path]
            val summary = open.takeIf { id == openId } ?: SessionSummary(at, path).also {
                open?.let(totals::add)
                openId = id
                open = it
            }
            summary.add(event[Events.eventType], path, at)
        }
    open?.let(totals::add)
    return totals
}

/**
 * Calculate bounce rate for a project within a time range.
 * A bounced session = only 1 unique page viewed AND no heartbeat events (left within 30s).
 * Must be called within an existing transaction.
 */
fun calculateBounceRate(id: UUID, start: LocalDateTime, end: LocalDateTime): Double =
    summarizeSessions(inPeriod(id, start, end, null)).bounceRate

/**
 * Generate a comprehensive project report for the given time window.
 *
 * This is the most expensive query in the application — it touches every
 * event row for the project in the period and computes 20+ breakdowns.
 * Results are cached by [se.onemanstudio.middleware.QueryCache] at the routing layer for 30 seconds.
 *
 * Internally it builds a `baseQuery` (project + time filter) and reuses
 * it via `.copy()` and `.adjustSelect()` to avoid redundant WHERE clauses.
 * The helper `getBreakdown(col)` produces a generic top-10 bar-chart
 * breakdown for any column (path, browser, OS, device, referrer, country).
 *
 * Session-level metrics (bounce rate, avg duration, entry/exit pages, conversion rate)
 * come from one pass over four columns in session order that keeps only running totals ([summarizeSessions]),
 * so the events themselves are never held in memory.
 *
 * @param id    Project UUID.
 * @param start Inclusive start of the reporting window.
 * @param end   Inclusive end of the reporting window.
 * @param only  Narrows every number to matching events, see [reportScope]; null for all traffic.
 * @return A fully populated [ProjectReport] ready for JSON serialization.
 */
fun generateReport(id: UUID, start: LocalDateTime, end: LocalDateTime, only: Op<Boolean>? = null): ProjectReport {
    return transaction {
        val inScope = inPeriod(id, start, end, only)
        val baseQuery = Events.selectAll().where { inScope }

        // View-based metrics count page views only: heartbeats, custom, scroll, outbound and
        // download events are not visits. Session metrics below still use every event.
        val pageViews = baseQuery.copy().andWhere { Events.eventType eq "pageview" }
        val totalViews = pageViews.count()

        // A visitor is someone with a page view, like the views they are shown next to
        val uniqueVisitors = pageViews.copy()
            .adjustSelect { this.select(Events.visitorHash) }
            .withDistinct()
            .count()

        // COUNT(col) skips empty values, so the empty group would always read 0 ("Unknown · 0"): it is left out.
        // withOther adds what the top 10 leave out as one "Other" row, for the lists the dashboard shows as shares;
        // fold merges rows first (a website's browsers, one row per browser)
        fun getBreakdown(
            col: Column<*>,
            withOther: Boolean = false,
            fold: (List<StatEntry>) -> List<StatEntry> = { it }
        ): List<StatEntry> {
            val countCol = col.count()
            val groups = pageViews.copy()
                .adjustSelect { this.select(col, countCol) }
                .andWhere { col.isNotNull() }
                .groupBy(col)
                .orderBy(countCol, SortOrder.DESC)
                .map { StatEntry(it[col]?.toString() ?: "Unknown", it[countCol]) }
                .let(fold)
            return if (withOther) topWithOther(groups) else groups.take(TOP_ROWS)
        }

        // AI-assistant referrals: page views only, grouped by referrer and folded per assistant
        val referrerCountCol = Events.referrer.count()
        val referrerCounts = Events.select(Events.referrer, referrerCountCol).where {
            inScope and (Events.eventType eq "pageview") and
            Events.referrer.isNotNull()
        }.groupBy(Events.referrer).map { it[Events.referrer] to it[referrerCountCol] }
        val referredVisits = referrerCounts.sumOf { it.second }
        val aiReferrals = referrerCounts
            .mapNotNull { (referrer, count) -> AiTraffic.assistantFor(referrer)?.let { it to count } }
            .groupBy({ it.first }, { it.second })
            .map { (assistant, counts) -> StatEntry(assistant, counts.sum()) }
            .sortedByDescending { it.value }

        val activityHeatmap = generateActivityHeatmap(id, start, end, only)
        val peakTimeAnalysis = analyzePeakTimes(activityHeatmap)

        // Custom events breakdown (separate query since it filters by eventType)
        val customEventsCountCol = Events.eventName.count()
        val customEvents = Events.select(Events.eventName, customEventsCountCol).where {
            inScope and (Events.eventType eq "custom") and
            Events.eventName.isNotNull()
        }.groupBy(Events.eventName)
            .orderBy(customEventsCountCol, SortOrder.DESC)
            .map { StatEntry(it[Events.eventName] ?: "Unknown", it[customEventsCountCol]) }
            .let(::topWithOther)

        // UTM campaign breakdowns
        val utmSources = getBreakdown(Events.utmSource).filter { it.label != "Unknown" }
        val utmMediums = getBreakdown(Events.utmMedium).filter { it.label != "Unknown" }
        val utmCampaigns = getBreakdown(Events.utmCampaign).filter { it.label != "Unknown" }

        // Scroll depth distribution
        val scrollDepthCountCol = Events.scrollDepth.count()
        val scrollDepthDistribution = Events.select(Events.scrollDepth, scrollDepthCountCol).where {
            inScope and (Events.eventType eq "scroll") and
            Events.scrollDepth.isNotNull()
        }.groupBy(Events.scrollDepth)
            .orderBy(Events.scrollDepth, SortOrder.ASC)
            .map { StatEntry("${it[Events.scrollDepth]}%", it[scrollDepthCountCol]) }

        // Session metrics: count, bounce rate, duration, entry/exit pages, conversion rate
        val sessions = summarizeSessions(inScope)
        val totalSessions = sessions.count
        val bounceRate = sessions.bounceRate
        val avgSessionDuration = sessions.averageSeconds

        fun topPaths(paths: Map<String, Long>) = paths.entries.sortedByDescending { it.value }
            .take(TOP_ROWS)
            .map { StatEntry(it.key, it.value) }

        // Entry and exit pages: the first and last page view of each session
        val entryPages = topPaths(sessions.entryPages)
        val exitPages = topPaths(sessions.exitPages)

        // Outbound links
        val outboundCountCol = Events.targetUrl.count()
        val outboundLinks = Events.select(Events.targetUrl, outboundCountCol).where {
            inScope and (Events.eventType eq "outbound") and
            Events.targetUrl.isNotNull()
        }.groupBy(Events.targetUrl)
            .orderBy(outboundCountCol, SortOrder.DESC)
            .limit(10)
            .map { StatEntry(it[Events.targetUrl] ?: "Unknown", it[outboundCountCol]) }

        // File downloads
        val downloadCountCol = Events.targetUrl.count()
        val fileDownloads = Events.select(Events.targetUrl, downloadCountCol).where {
            inScope and (Events.eventType eq "download") and
            Events.targetUrl.isNotNull()
        }.groupBy(Events.targetUrl)
            .orderBy(downloadCountCol, SortOrder.DESC)
            .limit(10)
            .map { StatEntry(it[Events.targetUrl] ?: "Unknown", it[downloadCountCol]) }

        // Regions/states — include country for context
        val regionCountCol = Events.region.count()
        val regions = pageViews.copy()
            .adjustSelect { this.select(Events.country, Events.region, regionCountCol) }
            .groupBy(Events.country, Events.region)
            .orderBy(regionCountCol, SortOrder.DESC)
            .limit(10)
            .filter { it[Events.region] != null && it[Events.region] != "Unknown" }
            .map { StatEntry("${it[Events.region]}, ${it[Events.country] ?: "Unknown"}", it[regionCountCol]) }

        // Overall conversion rate: sessions with at least one custom event / total sessions
        val sessionsWithConversion = sessions.converted
        val conversionRate = if (totalSessions > 0) {
            (sessionsWithConversion.toDouble() / totalSessions) * 100.0
        } else 0.0

        // A website's browsers are one row per browser; an app's are its versions
        val browsers = if (isApp(id)) {
            getBreakdown(Events.browser, withOther = true)
        } else {
            getBreakdown(Events.browser, withOther = true, fold = ::browserFamilies)
        }

        // Bots are turned away at /collect and only counted per hour: they have no browser, country or device to
        // narrow by, so a narrowed report has none
        val botTotal = BotHits.views.sum()
        val botViews = if (only != null) 0L else BotHits.select(botTotal)
            .where {
                (BotHits.projectId eq id) and
                    (BotHits.hour greaterEq start.truncatedTo(ChronoUnit.HOURS)) and (BotHits.hour lessEq end)
            }
            .single()[botTotal] ?: 0L

        ProjectReport(
            totalViews = totalViews,
            uniqueVisitors = uniqueVisitors,
            topPages = getBreakdown(Events.path),
            browsers = browsers,
            botViews = botViews,
            oss = getBreakdown(Events.os, withOther = true),
            devices = getBreakdown(Events.device, withOther = true),
            referrers = getBreakdown(Events.referrer, withOther = true),
            aiReferrals = aiReferrals,
            aiReferralVisits = aiReferrals.sumOf { it.value },
            referredVisits = referredVisits,
            countries = getBreakdown(Events.country, withOther = true),
            customEvents = customEvents,
            lastVisits = pageViews.copy()
                .orderBy(Events.timestamp, SortOrder.DESC)
                .limit(10)
                .map {
                    VisitSnippet(
                        path = it[Events.path],
                        timestamp = it[Events.timestamp].toApiString(),
                        city = it[Events.city],
                        country = it[Events.country]
                    )
                },
            activityHeatmap = activityHeatmap,
            peakTimeAnalysis = peakTimeAnalysis,
            bounceRate = bounceRate,
            utmSources = utmSources,
            utmMediums = utmMediums,
            utmCampaigns = utmCampaigns,
            scrollDepthDistribution = scrollDepthDistribution,
            totalSessions = totalSessions,
            avgSessionDuration = avgSessionDuration,
            entryPages = entryPages,
            exitPages = exitPages,
            outboundLinks = outboundLinks,
            fileDownloads = fileDownloads,
            regions = regions,
            conversionRate = conversionRate
        )
    }
}

/**
 * One country's page views in the period by region, or by city where no region was recorded, most first. Views with
 * neither are left out, so there is no "Unknown" row. Feeds the dashboard's drill-down into a country.
 */
fun getCountryRegions(id: UUID, country: String, start: LocalDateTime, end: LocalDateTime): List<StatEntry> = transaction {
    val views = Events.id.count()
    Events.select(Events.region, Events.city, views)
        .where {
            (Events.projectId eq id) and (Events.timestamp greaterEq start) and (Events.timestamp lessEq end) and
                (Events.eventType eq "pageview") and (Events.country eq country)
        }
        .groupBy(Events.region, Events.city)
        .mapNotNull { row -> (row[Events.region] ?: row[Events.city])?.let { place -> place to row[views] } }
        .groupBy({ it.first }, { it.second })
        .map { (place, counts) -> StatEntry(place, counts.sum()) }
        .sortedWith(compareByDescending<StatEntry> { it.value }.thenBy { it.label })
}

/**
 * Generate activity heatmap data (7 days × 24 hours) for the page views from [cutoff] to [end]
 */
fun generateActivityHeatmap(
    projectId: UUID,
    cutoff: LocalDateTime,
    end: LocalDateTime = LocalDateTime.now(),
    only: Op<Boolean>? = null
): List<ActivityCell> {
    return transaction {
        // Count by day of week (0=Sunday ... 6=Saturday) and hour, reading only the timestamps
        val counts = HashMap<Pair<Int, Int>, Long>()
        Events.select(Events.timestamp)
            .where { inPeriod(projectId, cutoff, end, only) and (Events.eventType eq "pageview") }
            .fetchSize(FETCH_ROWS)
            .forEachRow { event ->
                val timestamp = event[Events.timestamp]
                counts.merge(Pair(timestamp.dayOfWeek.value % 7, timestamp.hour), 1L, Long::plus)
            }

        counts.map { (cell, count) -> ActivityCell(dayOfWeek = cell.first, hourOfDay = cell.second, count = count) }
    }
}

/**
 * Analyze heatmap data to identify peak traffic times
 */
fun analyzePeakTimes(heatmapData: List<ActivityCell>): PeakTimeAnalysis {
    // Group by hour
    val hourTotals = heatmapData.groupBy { it.hourOfDay }
        .map { (hour, cells) ->
            StatEntry(
                label = "${hour}:00",
                value = cells.sumOf { it.count }
            )
        }
        .sortedByDescending { it.value }

    // Group by day
    val dayNames = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
    val dayTotals = heatmapData.groupBy { it.dayOfWeek }
        .map { (day, cells) ->
            StatEntry(
                label = dayNames[day],
                value = cells.sumOf { it.count }
            )
        }
        .sortedByDescending { it.value }

    return PeakTimeAnalysis(
        topHours = hourTotals.take(5),
        topDays = dayTotals.take(3),
        peakHour = heatmapData.maxByOrNull { it.count }?.hourOfDay ?: 0,
        peakDay = heatmapData.maxByOrNull { it.count }?.dayOfWeek ?: 0
    )
}

/**
 * Generate contribution calendar (last 365 days)
 */
fun generateContributionCalendar(projectId: UUID): ContributionCalendar {
    return transaction {
        val endDate = LocalDateTime.now()
        val startDate = endDate.minusDays(365)

        // Views and the visitors seen per date, reading two columns a batch at a time
        val perDay = HashMap<java.time.LocalDate, Pair<LongArray, HashSet<String>>>()
        Events.select(Events.timestamp, Events.visitorHash)
            .where { (Events.projectId eq projectId) and (Events.timestamp greaterEq startDate) and (Events.eventType eq "pageview") }
            .fetchSize(FETCH_ROWS)
            .forEachRow { event ->
                val (views, visitors) = perDay.getOrPut(event[Events.timestamp].toLocalDate()) { LongArray(1) to HashSet() }
                views[0]++
                visitors.add(event[Events.visitorHash])
            }
        val dailyData = perDay.map { (date, counts) -> Triple(date, counts.first[0], counts.second.size.toLong()) }

        val maxVisits = dailyData.maxOfOrNull { it.second } ?: 1L

        // Calculate intensity levels (0-4 scale like GitHub)
        val days = dailyData.map { (date, visits, uniqueVisitors) ->
            val level = when {
                visits == 0L -> 0
                visits < maxVisits * 0.25 -> 1
                visits < maxVisits * 0.50 -> 2
                visits < maxVisits * 0.75 -> 3
                else -> 4
            }

            ContributionDay(
                date = date.toString(),
                visits = visits,
                uniqueVisitors = uniqueVisitors,
                level = level
            )
        }.sortedBy { it.date }

        ContributionCalendar(
            days = days,
            maxVisits = maxVisits,
            startDate = startDate.toLocalDate().toString(),
            endDate = endDate.toLocalDate().toString()
        )
    }
}
