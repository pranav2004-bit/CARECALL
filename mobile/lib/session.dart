import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

/// Signed-in user + token, persisted so people stay signed in between launches.
class Session extends ChangeNotifier {
  Session(this.api);

  final ApiClient api;
  Map<String, dynamic>? user;
  bool ready = false;

  static const _tokenKey = 'carecall.token';
  static const _serverKey = 'carecall.server';

  String get role => user?['role'] as String? ?? '';
  String get name => user?['name'] as String? ?? '';
  String get firstName {
    final parts = name.split(' ');
    return name.startsWith('Dr.') && parts.length > 1 ? '${parts[0]} ${parts[1]}' : parts.first;
  }

  Future<void> restore() async {
    final prefs = await SharedPreferences.getInstance();
    final server = prefs.getString(_serverKey);
    if (server != null && server.isNotEmpty) api.baseUrl = server;
    api.token = prefs.getString(_tokenKey);
    if (api.token != null) {
      try {
        user = (await api.get('/auth/me'))['user'] as Map<String, dynamic>;
      } on ApiException {
        api.token = null;
        await prefs.remove(_tokenKey);
      }
    }
    ready = true;
    notifyListeners();
  }

  Future<void> signIn(String email, String password) async {
    final res = await api.post('/auth/login', {'email': email.trim(), 'password': password});
    api.token = res['token'] as String;
    user = res['user'] as Map<String, dynamic>;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokenKey, api.token!);
    notifyListeners();
  }

  /// Checks the server answers before saving it, so a typo does not lock people out.
  Future<void> setServer(String input) async {
    final url = ApiClient.normaliseServer(input);
    if (url == null) throw ApiException(400, 'Enter a web address such as carecall.onrender.com');
    final previous = api.baseUrl;
    api.baseUrl = url;
    try {
      await api.get('/health');
    } on ApiException {
      api.baseUrl = previous;
      throw ApiException(0, 'No CareCall server answered at $url. Check the address and your internet connection.');
    }
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_serverKey, url);
    notifyListeners();
  }

  Future<void> signOut() async {
    api.token = null;
    user = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokenKey);
    notifyListeners();
  }
}
