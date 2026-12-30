package com.cinevyx.editor

import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(CinevyxFilesPlugin::class.java)
        super.onCreate(savedInstanceState)
        // Adds the cross-origin isolation headers to every response the app serves to itself.
        bridge.webViewClient = IsolatedWebViewClient(bridge)
        // Lets Import offer the gallery as well as the Files app.
        val chrome = GalleryChromeClient(bridge)
        chrome.gallery = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris -> chrome.onGalleryResult(uris) }
        bridge.webView.webChromeClient = chrome
    }
}
