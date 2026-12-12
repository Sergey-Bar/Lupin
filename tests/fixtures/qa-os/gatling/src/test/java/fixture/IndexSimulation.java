package fixture;

import com.sun.net.httpserver.HttpServer;
import io.gatling.javaapi.core.ScenarioBuilder;
import io.gatling.javaapi.core.Simulation;
import io.gatling.javaapi.http.HttpProtocolBuilder;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

import static io.gatling.javaapi.core.CoreDsl.atOnceUsers;
import static io.gatling.javaapi.core.CoreDsl.scenario;
import static io.gatling.javaapi.http.HttpDsl.http;

/**
 * A load run against a target this simulation starts itself.
 *
 * The job has one container, so the target is the same JVM's `HttpServer` on loopback: the
 * evidence is Gatling's engine, its log and the adapter, not a public endpoint.
 */
public class IndexSimulation extends Simulation {
    private HttpServer server;

    @Override
    public void before() {
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 8080), 0);
            server.createContext("/index.html", exchange -> {
                byte[] body = "<h1>Lupin</h1>".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().add("content-type", "text/html; charset=utf-8");
                exchange.sendResponseHeaders(200, body.length);
                exchange.getResponseBody().write(body);
                exchange.close();
            });
            server.start();
        } catch (Exception cause) {
            throw new IllegalStateException("the fixture target did not start", cause);
        }
    }

    @Override
    public void after() {
        if (server != null) {
            server.stop(0);
        }
    }

    private final HttpProtocolBuilder protocol = http.baseUrl("http://127.0.0.1:8080");

    private final ScenarioBuilder scn = scenario("index").exec(http("index").get("/index.html"));

    {
        setUp(scn.injectOpen(atOnceUsers(2)).protocols(protocol));
    }
}
