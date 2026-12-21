package com.lupin.sdk;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;

/** Typed Java client for the Lupin API. */
public final class LupinClient {
  public static final class LupinApiError extends RuntimeException {
    public final int status;
    public final String code;

    public LupinApiError(int status, String code, String message) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }

  public record Run(String id, String status) {}

  public record RunList(java.util.List<Run> runs) {}

  private final String baseUrl;
  private final String token;
  private final HttpClient http;

  public LupinClient(String baseUrl, String token) {
    this(baseUrl, token, HttpClient.newHttpClient());
  }

  public LupinClient(String baseUrl, String token, HttpClient http) {
    this.baseUrl = baseUrl.replaceAll("/+$", "");
    this.token = token;
    this.http = http;
  }

  private String request(String method, String path, String body) {
    HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(baseUrl + path))
        .header("accept", "application/json");
    if (token != null && !token.isBlank()) {
      builder.header("authorization", "Bearer " + token);
    }
    if (body == null) {
      builder.method(method, HttpRequest.BodyPublishers.noBody());
    } else {
      builder.header("content-type", "application/json");
      builder.method(method, HttpRequest.BodyPublishers.ofString(body));
    }
    try {
      HttpResponse<String> response =
          http.send(builder.build(), HttpResponse.BodyHandlers.ofString());
      if (response.statusCode() < 200 || response.statusCode() >= 300) {
        String code = "UNKNOWN";
        if (response.body() != null && response.body().contains("\"code\":\"NOT_FOUND\"")) {
          code = "NOT_FOUND";
        }
        throw new LupinApiError(response.statusCode(), code, response.body());
      }
      return response.body();
    } catch (LupinApiError error) {
      throw error;
    } catch (Exception error) {
      throw new RuntimeException(error);
    }
  }

  public String listRuns(int limit) {
    return request("GET", "/api/v1/runs?limit=" + limit, null);
  }

  public String getRun(String id) {
    return request("GET", "/api/v1/runs/" + java.net.URLEncoder.encode(id, java.nio.charset.StandardCharsets.UTF_8), null);
  }

  public String ask(String question) {
    String escaped = question.replace("\\", "\\\\").replace("\"", "\\\"");
    return request("POST", "/api/v1/copilot/ask", "{\"question\":\"" + escaped + "\"}");
  }

  public Map<String, String> headers(String token) {
    return token == null ? Map.of() : Map.of("authorization", "Bearer " + token);
  }
}
