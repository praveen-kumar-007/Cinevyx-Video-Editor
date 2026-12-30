package com.cinevyx.editor

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(CinevyxFilesPlugin::class.java)
        super.onCreate(savedInstanceState)
        // Adds the cross-origin isolation headers to every response the app serves to itself.
        bridge.webViewClient = IsolatedWebViewClient(bridge)
    }
}
