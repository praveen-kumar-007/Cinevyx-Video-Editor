package com.cinevyx.editor

import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import com.getcapacitor.Bridge
import com.getcapacitor.BridgeWebViewClient

/**
 * Same headers the web and Windows builds send (COOP, COEP, CORP). Whether the Android WebView
 * then reports `crossOriginIsolated` depends on the WebView version; the app checks at start
 * and explains the consequence when it does not.
 */
class IsolatedWebViewClient(bridge: Bridge) : BridgeWebViewClient(bridge) {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
        val response = super.shouldInterceptRequest(view, request) ?: return null
        val headers = HashMap<String, String>(response.responseHeaders ?: emptyMap())
        headers["Cross-Origin-Opener-Policy"] = "same-origin"
        headers["Cross-Origin-Embedder-Policy"] = "require-corp"
        headers["Cross-Origin-Resource-Policy"] = "same-origin"
        response.responseHeaders = headers
        return response
    }
}
