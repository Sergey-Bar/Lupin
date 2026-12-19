package com.lupin.sdk;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;

/** Standalone conformance test (no test framework): run with java after javac. */
public final class ConformanceTest {
  public static void main(String[] args) throws Exception {
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    server.createContext("/api/v1/runs", exchange -> {
      byte[] body = "{\"runs\":[{\"id\":\"r1\",\"status\":\"passed\"}]}".getBytes();
      exchange.getResponseHeaders().add("content-type", "application/json");
      exchange.sendResponseHeaders(200, body.length);
      exchange.getResponseBody().write(body);
      exchange.close();
    });
    server.start();
    try {
      String base = "http://127.0.0.1:" + server.getAddress().getPort();
      LupinClient client = new LupinClient(base, "lupin_test");
      String runs = client.listRuns(2);
      if (!runs.contains("\"id\":\"r1\"")) throw new AssertionError("listRuns did not parse: " + runs);
    } finally {
      server.stop(0);
    }
    System.out.println("Lupin Java SDK conformance passed");
  }
}
