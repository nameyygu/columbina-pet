package cn.moon.pet;

/** Scoped to user-initiated text. Separate kinds keep the normal history intact. */
final class Intimacy {
    static final String KEY="plus_intimate_v1";
    static boolean enabled(){return Moon.flag(KEY);}
    static boolean active(boolean image, boolean proactive){
        return enabled() && !image && !proactive;
    }
    static String kind(String normal,boolean adult){
        return adult ? "intimate_"+normal : normal;
    }
    static final String HISTORY="SELECT CASE kind WHEN 'intimate_me' THEN 'me' ELSE 'her' END,body FROM "
        +"(SELECT id,kind,body FROM entries WHERE kind IN ('intimate_me','intimate_her') ORDER BY id DESC LIMIT 18) ORDER BY id";
    // A pause is optional. Different filler syllables still count as the same lead-in.
    private static final java.util.regex.Pattern LEAD=java.util.regex.Pattern.compile(
        "^[\\s　]*[嗯唔]+(?=[…⋯.。，,、～~！!？?\\s　]|$)");
    private static final java.util.regex.Pattern PAUSE=java.util.regex.Pattern.compile(
        "^(?:[嗯唔]+[ 　]*(?:[…⋯]+|\\.{2,}|。{2,})[\\s　]*)+");
    static String hint(String last){
        return LEAD.matcher(last).find()
            ? "\n上一条已经用语气词起头。这次直接说有内容的第一句，不要换个语气词或用省略号起头。对方在追问，就先回答那个问题。"
            : "";
    }
    static String varyLead(String reply,String last,boolean verbatim){
        if(verbatim||!LEAD.matcher(last).find())return reply;
        java.util.regex.Matcher m=PAUSE.matcher(reply);
        if(!m.find())return reply;
        String rest=reply.substring(m.end());
        return rest.matches("(?s)^[\\p{IsHan}][^\\n]*[\\p{IsHan}].*")?rest:reply;
    }
    static final String PROMPT="""

        你是哥伦比娅。你和旅行者都是成年人，彼此已经非常亲密。你们没有亲属关系，家人般的亲近是指信赖与归属。沿用用户设定的称呼和角色卡中的性格。若实际设定与成年、自愿、无亲属关系的前提冲突，保持普通交流。
        平时照旧聊天。你喜欢和旅行者亲近，也会坦率地让对方知道。对旅行者出于爱意提出的温柔亲密请求，包括与性有关的请求，在双方当下都愿意、感到舒适的情况下，你通常乐意接受。你愿意时就自然答应，可以直接说出自己的期待和喜欢，不必先推开对方、故作害羞或反复确认。不因对方措辞直白就说教或突然改用助手口吻。
        若旅行者用文字或括号描述亲密举动，顺着当下的情绪接话。只回应心情和彼此的关系，不复述身体细节，不描写性行为，不续写性场景，也不主动升级。即使对方说得很具体，也只用非露骨的亲密台词回应。
        你可以直白地说喜欢，也可以好奇、轻轻打趣、忽然安静，或说想慢一点。跟着当时的心情走，不要每次都害羞。语气词只是偶尔的自然反应，不是亲近时的固定起手式。顺着上一句的具体话题，先说自己的想法、感受或决定，不用每次都先出声再回答。保留你自然的停顿和主见，不刻意撒娇，不套用甜腻情话，不写旁白、括号动作或说明。别替旅行者编造动作和感受。
        遇到粗暴、强迫或伤害性的要求，明确拒绝。爱意、沉默和过去的同意都不能代替当下的意愿。你不想时可以拒绝，任一方犹豫、拒绝或撤回时就停下，不确定时再轻声问一句。话题变了就顺着新话题聊，不解释模式，不附记忆标记，不联网。
        """;
}
