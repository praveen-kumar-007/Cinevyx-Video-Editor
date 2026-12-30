package com.cinevyx.editor

import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Saves a finished export into the device's Movies/Cinevyx folder in chunks (never the whole
 * file in memory) and opens the system share sheet.
 */
@CapacitorPlugin(name = "CinevyxFiles")
class CinevyxFilesPlugin : Plugin() {
    private class Save(val uri: Uri, val stream: OutputStream, val mime: String, val pending: Boolean)

    private val saves = ConcurrentHashMap<String, Save>()

    /** Whether this phone has a gallery picker. Without one, Import goes straight to the Files app. */
    @PluginMethod
    fun mediaSources(call: PluginCall) {
        val gallery = try {
            ActivityResultContracts.PickVisualMedia.isPhotoPickerAvailable(context)
        } catch (e: Exception) {
            false
        }
        call.resolve(JSObject().put("gallery", gallery))
    }

    /** Chooses where the next file chooser opens: "gallery" or "files". */
    @PluginMethod
    fun setPickSource(call: PluginCall) {
        GalleryChromeClient.nextSource = call.getString("source")
        call.resolve()
    }

    @PluginMethod
    fun beginSave(call: PluginCall) {
        val name = call.getString("name")?.replace(Regex("[\\\\/:*?\"<>|]"), "_")
        val mime = call.getString("mime") ?: "video/mp4"
        if (name.isNullOrBlank()) {
            call.reject("name is required")
            return
        }
        try {
            val save = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Video.Media.DISPLAY_NAME, name)
                    put(MediaStore.Video.Media.MIME_TYPE, mime)
                    put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Cinevyx")
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val uri = resolver.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
                    ?: throw IllegalStateException("Could not create the video in Movies")
                Save(uri, resolver.openOutputStream(uri) ?: throw IllegalStateException("Could not open the video for writing"), mime, true)
            } else {
                // Android 8 and 9: app-owned external folder, shared through the FileProvider.
                val dir = File(context.getExternalFilesDir(Environment.DIRECTORY_MOVIES), "Cinevyx").apply { mkdirs() }
                val file = File(dir, name)
                val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
                Save(uri, file.outputStream(), mime, false)
            }
            val id = UUID.randomUUID().toString()
            saves[id] = save
            call.resolve(JSObject().put("id", id))
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not start saving", e)
        }
    }

    @PluginMethod
    fun appendChunk(call: PluginCall) {
        val save = saves[call.getString("id")]
        val data = call.getString("base64")
        if (save == null || data == null) {
            call.reject("Unknown save or missing data")
            return
        }
        try {
            save.stream.write(Base64.decode(data, Base64.DEFAULT))
            call.resolve()
        } catch (e: Exception) {
            call.reject(e.message ?: "Write failed", e)
        }
    }

    @PluginMethod
    fun finishSave(call: PluginCall) {
        val save = saves.remove(call.getString("id"))
        if (save == null) {
            call.reject("Unknown save")
            return
        }
        try {
            save.stream.flush()
            save.stream.close()
            if (save.pending) {
                val done = ContentValues().apply { put(MediaStore.Video.Media.IS_PENDING, 0) }
                context.contentResolver.update(save.uri, done, null, null)
            }
            if (call.getBoolean("share", false) == true) {
                val send = Intent(Intent.ACTION_SEND).apply {
                    type = save.mime
                    putExtra(Intent.EXTRA_STREAM, save.uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(send, null))
            }
            call.resolve(JSObject().put("uri", save.uri.toString()))
        } catch (e: Exception) {
            call.reject(e.message ?: "Could not finish saving", e)
        }
    }
}
