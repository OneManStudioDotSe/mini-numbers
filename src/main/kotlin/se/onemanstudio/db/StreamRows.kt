package se.onemanstudio.db

import org.jetbrains.exposed.v1.core.ResultRow
import org.jetbrains.exposed.v1.jdbc.Query
import org.jetbrains.exposed.v1.jdbc.statements.jdbc.JdbcResult
import org.jetbrains.exposed.v1.jdbc.transactions.TransactionManager

/**
 * Runs [action] on each row of this query as the database hands it over, holding one row at a time.
 *
 * Exposed's own iteration (`forEach`, `map`) first copies every row of a SQLite query into a list, because SQLite
 * cannot keep two results open on one connection; a report over a million events then needs them all in memory.
 * Use this for a pass over many events. [action] must not read from the database itself.
 * Must be called within an existing transaction.
 */
fun Query.forEachRow(action: (ResultRow) -> Unit) {
    val fields = set.realFields.toSet().mapIndexed { index, expression -> expression to index }.toMap()
    TransactionManager.current().execQuery(this) { rows ->
        rows.use {
            val row = JdbcResult(rows)
            while (rows.next()) action(ResultRow.create(row, fields))
        }
    }
}
