package se.onemanstudio.api.models.dashboard

import kotlinx.serialization.Serializable

/**
 * Comparison report containing current and previous period data
 * Used for period-over-period analysis in the analytics dashboard
 */
@Serializable
data class ComparisonReport(
    val current: ProjectReport,
    val previous: ProjectReport,
    val timeSeries: List<TimeSeriesPoint>,
    /** Only on a report narrowed with Filter by: the values to choose from, counted over all traffic (see filterOptions). */
    val filterOptions: Map<String, List<se.onemanstudio.api.models.StatEntry>>? = null
)
