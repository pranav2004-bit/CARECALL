import 'dart:convert';

import 'package:http/http.dart' as http;

/// Base URL of the CareCall API. Override at build time:
///   flutter run --dart-define=API_URL=https://carecall.example.com
/// The default suits a web build or iOS simulator talking to a local server;
/// on an Android emulator use http://10.0.2.2:4000.
const String apiBaseUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.38.211.168:4000');

/// The web portal, opened for video calls, online payment and document uploads. In
/// production the API serves the portal, so this defaults to the API's address.
const String webBaseUrl = String.fromEnvironment('WEB_URL', defaultValue: apiBaseUrl);

class ApiException implements Exception {
  ApiException(this.status, this.message, [this.fieldErrors = const {}]);

  final int status;
  final String message;
  final Map<String, String> fieldErrors;

  @override
  String toString() => message;
}

/// Thin JSON client. The mobile app authenticates with a Bearer token (the web
/// portal uses an httpOnly cookie for the same session).
class ApiClient {
  ApiClient({http.Client? client, this.baseUrl = apiBaseUrl}) : _http = client ?? http.Client();

  final http.Client _http;

  /// Server address. Starts as the build-time API_URL and can be changed on the sign-in
  /// screen, so one APK works with whichever server the pilot runs on.
  String baseUrl;
  String? token;

  /// The web portal lives on the same server unless WEB_URL was set at build time.
  String get webUrl => const bool.hasEnvironment('WEB_URL') ? webBaseUrl : baseUrl;

  /// Cleans up what someone typed: adds https://, drops a trailing slash or /api.
  static String? normaliseServer(String input) {
    var v = input.trim();
    if (v.isEmpty) return null;
    if (!v.startsWith('http://') && !v.startsWith('https://')) v = 'https://$v';
    v = v.replaceAll(RegExp(r'/+$'), '');
    if (v.endsWith('/api')) v = v.substring(0, v.length - 4);
    final uri = Uri.tryParse(v);
    if (uri == null || uri.host.isEmpty) return null;
    return v;
  }

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  Future<Map<String, dynamic>> get(String path) => _send('GET', path);
  Future<Map<String, dynamic>> post(String path, [Object? body]) => _send('POST', path, body);
  Future<Map<String, dynamic>> patch(String path, Object body) => _send('PATCH', path, body);

  Future<Map<String, dynamic>> _send(String method, String path, [Object? body]) async {
    final uri = Uri.parse('$baseUrl/api$path');
    http.Response res;
    try {
      final req = http.Request(method, uri)..headers.addAll(_headers);
      if (body != null) req.body = jsonEncode(body);
      res = await http.Response.fromStream(await _http.send(req).timeout(const Duration(seconds: 20)));
    } catch (_) {
      throw ApiException(0, 'Cannot reach CareCall. Check your internet connection.');
    }
    final data = res.body.isEmpty ? <String, dynamic>{} : jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      final details = (data['details'] as List?) ?? const [];
      final fields = <String, String>{
        for (final d in details)
          if (d is Map && d['field'] != null) d['field'] as String: d['message'] as String,
      };
      throw ApiException(res.statusCode, (data['error'] as String?) ?? 'Request failed (${res.statusCode})', fields);
    }
    return data;
  }
}
