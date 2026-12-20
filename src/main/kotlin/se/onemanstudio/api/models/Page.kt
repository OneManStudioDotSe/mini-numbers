package se.onemanstudio.api.models

import kotlinx.serialization.Serializable

/** One page of a list, for the admin lists that take `?page=` (from 0) and `?limit=`. */
@Serializable
data class Page<T>(
    val data: List<T>,
    val total: Long,
    val page: Int,
    val limit: Int,
    val totalPages: Long
)

/** Page [page] of this list, [limit] rows to a page. A page past the end is empty. */
fun <T> List<T>.page(page: Int, limit: Int): Page<T> {
    val from = (page.toLong() * limit).coerceAtMost(size.toLong()).toInt()
    val to = (from.toLong() + limit).coerceAtMost(size.toLong()).toInt()
    return Page(subList(from, to), size.toLong(), page, limit, (size.toLong() + limit - 1) / limit)
}
