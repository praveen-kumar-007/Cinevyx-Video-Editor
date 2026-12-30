package com.cinevyx.editor

import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebChromeClient

/**
 * Lets the app ask for the gallery (Android's photo picker, which needs no permission) in place of
 * the Files app the next time the page opens a file chooser. The picked items go back to the page
 * as ordinary files, read straight from the gallery without being copied into memory.
 */
class GalleryChromeClient(bridge: Bridge) : BridgeWebChromeClient(bridge) {
    companion object {
        /** Set by CinevyxFilesPlugin.setPickSource; used once by the next file chooser. */
        @Volatile var nextSource: String? = null
    }

    lateinit var gallery: ActivityResultLauncher<PickVisualMediaRequest>
    private var pending: ValueCallback<Array<Uri>>? = null

    fun onGalleryResult(uris: List<Uri>) {
        pending?.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
        pending = null
    }

    override fun onShowFileChooser(webView: WebView, filePathCallback: ValueCallback<Array<Uri>>, fileChooserParams: FileChooserParams): Boolean {
        val source = nextSource
        nextSource = null
        if (source != "gallery") return super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
        pending?.onReceiveValue(null)
        pending = filePathCallback
        return try {
            gallery.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
            true
        } catch (e: Exception) {
            // No gallery after all: fall back to the Files app.
            pending = null
            super.onShowFileChooser(webView, filePathCallback, fileChooserParams)
        }
    }
}
