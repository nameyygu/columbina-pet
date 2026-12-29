package cn.moon.pet;
import org.json.*;
public class ToneCheck {
    static int n;
    static void ok(boolean b){if(!b)throw new AssertionError("natural chat check "+(n+1));n++;}
    static String[] render(String s,String q,boolean image){
        return ChatTone.render(new String[]{s,"",""},q,image);
    }
    public static void main(String[] args)throws Exception{
        String memo="图上有蓝船，船名海鸥号。";
        String s="唔……这艘船的名字，像是会飞走呢。";
        String fields="\n<pet_note>"+memo+"</pet_note>";
        String[] r=render(s+fields,"看看这张",true);
        ok(r[0].equals(s)&&r[3].equals(memo)&&r[1].isEmpty());
        ok(render("嗯……好。","",true)[0].equals("嗯……好。"));
        ok(render(s+"\n<pet_note>没闭合","",true)[0].equals(s));
        ok(render(s+fields+fields,"",true)[0].equals(s));
        ok(render(s+"\n<pet_note>验证码123456</pet_note>","",true)[3].isEmpty());
        ok(render("<pet_note>船</pet_note>","",true)[0].length()>0);
        ok(render(s+"\n\n**图中要点：** 蓝船","",true)[0].equals(s));
        ok(render("## 发现\n- **蓝船**\n- 海鸥","看看",true)[0].equals("发现\n蓝船\n海鸥"));
        ok(render("- 甲\n- 乙","请分点回答",false)[0].startsWith("- 甲"));
        ok(render("图中要点：原文\n- 原字","逐字转写",true)[0].equals("图中要点：原文\n- 原字"));
        ok(render("3×2 = 6\n-3.2","",true)[0].contains("-3.2"));
        ok(render(s+fields,"",false)[0].equals(s));
        ok(render(s,"",false)[0].equals(s));
        ok(render("链接 https://example.org/test","",false)[0].endsWith("example.org/test"));
        String old=s+"\n\n图中要点："+memo;
        ok(ChatTone.display("screenReply",old).equals(s));
        ok(ChatTone.display("photoReply",old).equals(s));
        ok(ChatTone.display("me",old).equals(old));
        ok(!ChatTone.instructions("逐字提取",true,true).contains("<pet_note>"));
        ok(!ChatTone.instructions("看看",true,false).contains("<pet_note>"));
        ok(!ChatTone.instructions("陪我聊天",false,true).contains("<pet_note>"));
        ok(ChatTone.instructions("分点讲",false,true).contains("逐条"));
        JSONArray h=new JSONArray().put(Brain.msg("user","[图片]")).put(Brain.msg("assistant","[上次相册回复] "+old));
        ChatTone.cleanHistory(h);
        ok(h.getJSONObject(0).getString("content").contains("海鸥号")&&!h.getJSONObject(1).getString("content").contains("图中要点"));
        String normal=Plus.prepare(h,"看看","只处理本次截图。",true,false);
        ok(normal.contains("<pet_note>")&&!normal.contains("图中要点")&&normal.contains("不默认逐项解说"));
        String sample="唔……\n- 六个道：3×2 = 6。\n- 九个道：3×3 = 9。\n\n……人类还真是什么时候都能想到做算术呢。";
        String legacy=sample+"\n\n图中要点：评论区里的谐音梗。";
        ok(ChatTone.display("screenReply",legacy).equals(sample.replace("- ","")));
        ok(render(legacy,"不用详细解释",true)[0].equals(sample.replace("- ","")));
        ok(render(legacy,"详细解释",true)[0].equals(sample));
        ok(render("## **看**\n- https://example.org","这个列表好看吗",false)[0].equals("看\nhttps://example.org"));
        ok(render("1、__月亮__\n+ 星星","别分点",false)[0].equals("月亮\n星星"));
        ok(render(s+fields,"只回复一句",true)[0].equals(s));
        ok(ChatTone.display("photoReply","图中要点：原文\n- 原字").equals("图中要点：原文\n- 原字"));
        ok(ChatTone.instructions("不要逐条分析",true,true).contains("不主动总结"));
        ok(render(s+"\n〔先前画面资料，仅作背景〕"+memo,"刚才呢",false)[0].equals(s));
        System.out.println(n+" tone/visibility checks passed");
        if(args.length>0){
            ChatTone.ready=true;
            for(String q:new String[]{ChatTone.TABLE,ChatTone.CLEAN,ChatTone.INSERT,ChatTone.TRIM,ChatTone.EXPIRE,Plus.history(false),Plus.history(true),Plus.sql(false,false),r[0],r[3]})System.out.println(q);
        }
    }
}
