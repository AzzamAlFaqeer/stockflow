import 'dart:convert';
import 'package:flutter/services.dart';

/// Non-web fallback: copies the CSV text to the clipboard (no file-system plugin
/// is bundled). Returns a short Arabic message describing what happened.
Future<String> saveCsv(String filename, Uint8List bytes) async {
  var text = '';
  try {
    text = utf8.decode(bytes);
  } catch (_) {}
  await Clipboard.setData(ClipboardData(text: text));
  return 'نُسخ محتوى $filename إلى الحافظة، الصقه في Excel أو أي محرر';
}
