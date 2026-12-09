package com.yirenshi.meals

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

class DeviceHealthPermissionActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            V3Theme {
                Surface(color = MaterialTheme.colorScheme.background, modifier = Modifier.fillMaxSize()) {
                    Column(Modifier.padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Text("设备健康数据权限", style = MaterialTheme.typography.headlineMedium)
                        Text("应用只读取 Health Connect 中最近 30 天的睡眠和运动记录，用于生成本机迁移预览。")
                        Text("你可以先预览来源、日期与重复记录，确认后保存到本机。")
                        Text("设备来源包名、原记录 ID、日期和时区用于识别重复记录。健康记录不会上传到账号服务。")
                        Text("你可以随时在系统健康权限设置中撤销访问。撤销后，已经确认保存的本机手记不会自动删除。")
                        SecondaryAction("返回", ::finish)
                    }
                }
            }
        }
    }
}
