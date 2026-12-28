package se.onemanstudio.api.models.dashboard

import kotlinx.serialization.Serializable
import se.onemanstudio.api.models.StatEntry

@Serializable
data class ProjectReport(
    val totalViews: Long,
    val uniqueVisitors: Long,
    val topPages: List<StatEntry>,
    val browsers: List<StatEntry>,
    /** Page views from bots in the period, turned away and only counted (BotHits); 0 when the report is narrowed */
    val botViews: Long,
    val oss: List<StatEntry>,
    val devices: List<StatEntry>,
    val referrers: List<StatEntry>,
    val countries: List<StatEntry>,
    val customEvents: List<StatEntry>,
    val lastVisits: List<VisitSnippet>,
    val activityHeatmap: List<ActivityCell>,
    val peakTimeAnalysis: PeakTimeAnalysis,
    val bounceRate: Double, // Percentage of single-page sessions with no heartbeat
    // UTM campaign tracking
    val utmSources: List<StatEntry> = emptyList(),
    val utmMediums: List<StatEntry> = emptyList(),
    val utmCampaigns: List<StatEntry> = emptyList(),
    // Scroll depth distribution
    val scrollDepthDistribution: List<StatEntry> = emptyList(),
    // Session metrics
    val totalSessions: Long = 0,
    val avgSessionDuration: Double = 0.0,
    // Entry and exit pages
    val entryPages: List<StatEntry> = emptyList(),
    val exitPages: List<StatEntry> = emptyList(),
    // Outbound links and file downloads
    val outboundLinks: List<StatEntry> = emptyList(),
    val fileDownloads: List<StatEntry> = emptyList(),
    // Region/state geography
    val regions: List<StatEntry> = emptyList(),
    // Overall conversion rate
    val conversionRate: Double = 0.0,

    // AI-assistant referrals (page views whose referrer host is a known assistant)
    val aiReferrals: List<StatEntry> = emptyList(),
    val aiReferralVisits: Long = 0,
    val referredVisits: Long = 0 // page views with any external referrer, for the share
)
