package com.yirenshi.meals

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Button
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.io.IOException
import org.json.JSONException

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val catalog = try {
            loadRecipeCatalog(assets)
        } catch (_: IOException) {
            null
        } catch (_: JSONException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
        setContent {
            MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme() else lightColorScheme()) {
                Surface(modifier = Modifier.fillMaxSize()) {
                    if (catalog != null) {
                        MealPlanner(catalog)
                    } else {
                        Box(Modifier.safeDrawingPadding().padding(16.dp), contentAlignment = Alignment.Center) {
                            Text(stringResource(R.string.catalog_unavailable))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MealPlanner(catalog: RecipeCatalog) {
    var portions by rememberSaveable { mutableStateOf(linkedMapOf<String, Int>()) }
    var showingList by rememberSaveable { mutableStateOf(false) }
    val recipeScroll = rememberLazyListState()
    BackHandler(enabled = showingList) { showingList = false }

    Column(
        modifier = Modifier.fillMaxSize().safeDrawingPadding().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            stringResource(if (showingList) R.string.shopping_list else R.string.pick_recipes),
            style = MaterialTheme.typography.headlineMedium,
        )
        if (showingList) {
            val groceries = remember(catalog, portions) { catalog.shoppingList(portions) }
            LazyColumn(modifier = Modifier.weight(1f)) {
                items(groceries) { item ->
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(item.name, Modifier.weight(1f))
                        Text(stringResource(R.string.quantity_with_unit, item.quantity.stripTrailingZeros().toPlainString(), item.unit))
                    }
                    HorizontalDivider()
                }
            }
            OutlinedButton(
                onClick = { showingList = false },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(stringResource(R.string.edit_selection))
            }
        } else {
            LazyColumn(modifier = Modifier.weight(1f), state = recipeScroll) {
                items(catalog.recipes, key = { it.id }) { recipe ->
                    RecipeRow(recipe, portions[recipe.id] ?: 0, catalog.maxServings) { count ->
                        portions = LinkedHashMap(portions).apply {
                            if (count == 0) remove(recipe.id) else put(recipe.id, count)
                        }
                    }
                    HorizontalDivider()
                }
            }
            Button(
                onClick = { showingList = true },
                enabled = portions.isNotEmpty(),
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            ) {
                Text(if (portions.isEmpty()) stringResource(R.string.generate_list)
                     else stringResource(R.string.generate_selected, portions.size))
            }
        }
    }
}

@Composable
private fun RecipeRow(recipe: Recipe, count: Int, maxServings: Int, onChange: (Int) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(recipe.name, modifier = Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
        if (count == 0) {
            val label = stringResource(R.string.select_recipe, recipe.name)
            OutlinedButton(
                onClick = { onChange(1) },
                modifier = Modifier.heightIn(min = 48.dp).semantics { contentDescription = label },
            ) {
                Text(stringResource(R.string.select_serving))
            }
        } else {
            val minusLabel = stringResource(if (count == 1) R.string.remove_recipe else R.string.remove_serving, recipe.name)
            IconButton(onClick = { onChange(count - 1) }, modifier = Modifier.semantics { contentDescription = minusLabel }) {
                Text("−", style = MaterialTheme.typography.titleLarge)
            }
            Text(stringResource(R.string.servings_count, count))
            val plusLabel = stringResource(R.string.add_serving, recipe.name)
            IconButton(
                onClick = { onChange(count + 1) }, enabled = count < maxServings,
                modifier = Modifier.semantics { contentDescription = plusLabel },
            ) {
                Text("+", style = MaterialTheme.typography.titleLarge)
            }
        }
    }
}
