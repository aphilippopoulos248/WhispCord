package dev.saseq.whispcord;

import net.dv8tion.jda.api.JDA;
import net.dv8tion.jda.api.components.actionrow.ActionRow;
import net.dv8tion.jda.api.components.buttons.Button;
import net.dv8tion.jda.api.entities.Guild;
import net.dv8tion.jda.api.entities.Message;
import net.dv8tion.jda.api.entities.channel.middleman.GuildChannel;
import net.dv8tion.jda.api.entities.channel.middleman.GuildMessageChannel;
import net.dv8tion.jda.api.utils.messages.MessageCreateBuilder;
import org.springframework.ai.tool.annotation.Tool;
import org.springframework.ai.tool.annotation.ToolParam;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Whispcord's one tool that writes to Discord on its own behalf: posting its chat replies.
 * Read and status tools live in {@link WhispcordService}; incoming mentions and button clicks are
 * handled by {@link DiscordChatListener}.
 */
@Service
public class WhispcordChatService {

    /** Discord's message limit. */
    static final int CHAT_MAX_CONTENT = 2000;
    private static final Pattern CHAT_BUTTON =
            Pattern.compile("^(approve|confirm|cancel):" + DiscordChatListener.RUN_ID_REGEX + "$");

    private final JDA jda;

    public WhispcordChatService(JDA jda) {
        this.jda = jda;
    }

    /**
     * Posts Whispcord's own reply in a channel (Discord chat: plans, questions, results). Never
     * pings anyone except, on a reply, the administrator who mentioned the bot, so text derived
     * from server content can't mass-mention. Buttons are limited to Whispcord's approve, confirm
     * and cancel actions on a run, handled by DiscordChatListener.
     *
     * Not in the orchestrator's TOOL_SPECS, so Claude can never call it.
     */
    @Tool(name = "post_chat_message",
            description = "Whispcord internal: posts Whispcord's chat reply in a channel, optionally with run approval buttons")
    public String postChatMessage(
            @ToolParam(description = "Discord server ID") String guildId,
            @ToolParam(description = "Channel or thread ID in that server") String channelId,
            @ToolParam(description = "Message text (cut to 2000 characters)") String content,
            @ToolParam(description = "Message to reply to, in the same channel", required = false) String replyToMessageId,
            @ToolParam(description = "Comma-separated buttons as action:runId, action one of approve, confirm, cancel", required = false) String buttons) {
        Guild guild = WhispcordService.requireGuild(jda, guildId);
        GuildChannel channel = channelId == null ? null : guild.getGuildChannelById(channelId);
        if (!(channel instanceof GuildMessageChannel target)) {
            throw new IllegalArgumentException("Channel " + channelId + " is not a text channel in this server");
        }
        String text = content == null || content.isBlank() ? "(no message)" : content;
        if (text.length() > CHAT_MAX_CONTENT) text = text.substring(0, CHAT_MAX_CONTENT - 1) + "…";

        List<Button> row = new ArrayList<>();
        if (buttons != null && !buttons.isBlank()) {
            for (String raw : buttons.split(",")) {
                String spec = raw.trim();
                if (spec.isEmpty()) continue;
                if (!CHAT_BUTTON.matcher(spec).matches()) throw new IllegalArgumentException("Bad button: " + spec);
                String action = spec.substring(0, spec.indexOf(':'));
                String id = DiscordChatListener.PREFIX + spec;
                row.add(switch (action) {
                    case "approve" -> Button.success(id, "Approve");
                    case "confirm" -> Button.danger(id, "Approve (type DELETE)");
                    default -> Button.secondary(id, "Cancel");
                });
            }
        }

        MessageCreateBuilder builder = new MessageCreateBuilder()
                .setContent(text)
                .setAllowedMentions(EnumSet.noneOf(Message.MentionType.class))
                .mentionRepliedUser(true);
        if (!row.isEmpty()) builder.setComponents(ActionRow.of(row));

        var action = target.sendMessage(builder.build());
        if (replyToMessageId != null && replyToMessageId.matches("\\d{17,20}")) {
            action = action.setMessageReference(replyToMessageId).failOnInvalidReply(false);
        }
        Message sent = action.complete();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("messageId", sent.getId());
        out.put("channelId", target.getId());
        return Json.write(out);
    }
}
