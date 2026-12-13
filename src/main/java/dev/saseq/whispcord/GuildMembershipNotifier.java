package dev.saseq.whispcord;

import net.dv8tion.jda.api.JDA;
import net.dv8tion.jda.api.entities.Guild;
import net.dv8tion.jda.api.events.guild.GuildJoinEvent;
import net.dv8tion.jda.api.events.guild.GuildLeaveEvent;
import net.dv8tion.jda.api.hooks.ListenerAdapter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Posts guild join/leave events to the Whispcord orchestrator so a server is marked
 * Disconnected as soon as someone kicks the bot. Disabled unless WHISPCORD_EVENTS_WEBHOOK_URL is set.
 */
@Component
public class GuildMembershipNotifier extends ListenerAdapter {

    private static final Logger log = LoggerFactory.getLogger(GuildMembershipNotifier.class);

    private final OrchestratorWebhook webhook;

    public GuildMembershipNotifier(JDA jda, OrchestratorWebhook webhook) {
        this.webhook = webhook;
        if (webhook.isEnabled()) {
            jda.addEventListener(this);
            log.info("Whispcord guild membership events will be posted to the orchestrator");
        }
    }

    @Override
    public void onGuildJoin(GuildJoinEvent event) {
        post("guild_join", event.getGuild());
    }

    @Override
    public void onGuildLeave(GuildLeaveEvent event) {
        post("guild_leave", event.getGuild());
    }

    private void post(String type, Guild guild) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("type", type);
        body.put("guildId", guild.getId());
        body.put("guildName", guild.getName());
        webhook.post(body, type, guild.getId());
    }
}
