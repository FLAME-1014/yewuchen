package com.yirenshi.meals

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun PlannerCalendarDates(life: LifeData, dates: List<String>, selected: String, onSelect: (String) -> Unit) {
    dates.chunked(7).forEach { week ->
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            week.forEach { date ->
                val count = plannerAgenda(life, date).size
                TextButton(onClick = { onSelect(date) }, modifier = Modifier.width(52.dp).heightIn(min = 56.dp),
                    contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp),
                    colors = ButtonDefaults.textButtonColors(containerColor = if (selected == date) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface)) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(date.takeLast(2), maxLines = 1)
                        Text(if (count == 0) "·" else count.toString(), maxLines = 1, style = MaterialTheme.typography.labelSmall)
                    }
                }
            }
        }
    }
}
