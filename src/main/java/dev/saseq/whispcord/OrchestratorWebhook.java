package dev.saseq.whispcord;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

/**
 * Sends Whispcord events (guild join/leave, live-watch messages, Discord chat) to the orchestrator
 * at WHISPCORD_EVENTS_WEBHOOK_URL, authenticated with WHISPCORD_MCP_SECRET when it is set.
 * When the URL is not set, {@link #isEnabled()} is false and the listeners don't register.
 */
@Component
public class OrchestratorWebhook {

    private static final Logger log = LoggerFactory.getLogger(OrchestratorWebhook.class);

    private final String url;
    private final String secret;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();

    public OrchestratorWebhook(@Value("${WHISPCORD_EVENTS_WEBHOOK_URL:}") String url,
                               @Value("${WHISPCORD_MCP_SECRET:}") String secret) {
        this.url = url == null ? "" : url.trim();
        this.secret = secret;
    }

    public boolean isEnabled() {
        return !url.isEmpty();
    }

    /** Posts the body and returns the orchestrator's response (for callers that show it). */
    public CompletableFuture<HttpResponse<String>> send(Map<String, Object> body) {
        return http.sendAsync(request(body), HttpResponse.BodyHandlers.ofString());
    }

    /**
     * Posts the body and only logs failures. {@code what} names the event in the log; message
     * text is never logged.
     */
    public void post(Map<String, Object> body, String what, String guildId) {
        http.sendAsync(request(body), HttpResponse.BodyHandlers.discarding())
                .whenComplete((res, err) -> {
                    if (err != null) {
                        log.warn("Failed to post {} for guild {}: {}", what, guildId, err.getMessage());
                    } else if (res.statusCode() >= 300) {
                        log.warn("Orchestrator rejected {} for guild {}: HTTP {}", what, guildId, res.statusCode());
                    }
                });
    }

    private HttpRequest request(Map<String, Object> body) {
        HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(Json.write(body)));
        if (secret != null && !secret.isBlank()) {
            req.header("Authorization", "Bearer " + secret);
        }
        return req.build();
    }
}
