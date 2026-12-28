package cn.moon.pet;

import java.util.*;
import java.time.*;
import java.time.format.DateTimeFormatter;
import static cn.moon.pet.Moon.*;

// Only fixed writing cues and local phrases are kept here, never user input or model output.
final class Conversation {
    private static final Map<List<String>,Deque<String>> pools=new HashMap<>();
    static synchronized String vary(String... choices){
        List<String> key=Arrays.asList(choices);
        Deque<String> queue=pools.computeIfAbsent(key,k->new ArrayDeque<>());
        if(queue.isEmpty()){
            List<String> cycle=new ArrayList<>(key);
            Collections.shuffle(cycle,rand);
            queue.addAll(cycle);
        }
        String next=queue.removeFirst();
        if(queue.isEmpty()&&key.size()>1){
            List<String> cycle=new ArrayList<>(key);
            Collections.shuffle(cycle,rand);
            if(next.equals(cycle.get(0)))Collections.swap(cycle,0,1+rand.nextInt(cycle.size()-1));
            queue.addAll(cycle);
        }
        return next;
    }

    static String direction(boolean auto,boolean image){
        if(image)return Profile.line("direction1");
        if(auto)return Profile.line("direction2");
        return Profile.line("direction3");
    }

    static String welcome(){
        return Profile.line("welcome1");
    }
    static String thinking(){
        return Profile.line("thinking1");
    }
    static String reminder(String time){
        return switch(time){
            case "08:00" -> Profile.line("reminder1");
            case "12:00" -> Profile.line("reminder2");
            case "18:30" -> Profile.line("reminder3");
            case "22:30" -> Profile.line("reminder4");
            case "23:30" -> Profile.line("reminder5");
            case "water" -> Profile.line("reminder6");
            default -> throw new IllegalArgumentException(time);
        };
    }
    static String custom(String task){
        return Profile.line("custom1")+task;
    }
    static String nudge(){
        int h=LocalTime.now().getHour();
        if(h>=19)return Profile.line("nudge1");
        if(h<11)return Profile.line("nudge2");
        return Profile.line("nudge3");
    }
    static String facts(String question){
        LocalDateTime now=LocalDateTime.now();
        List<String> values=new ArrayList<>();
        if(question.matches("(?s).*(几号|几月|日期|哪天).*"))values.add(now.format(DateTimeFormatter.ofPattern("M月d日")));
        if(question.matches("(?s).*(星期几|周几).*"))values.add(now.format(DateTimeFormatter.ofPattern("EEEE",Locale.CHINA)));
        if(question.matches("(?s).*(几点|现在时间|现在的时间).*"))values.add(now.format(DateTimeFormatter.ofPattern("HH:mm")));
        if(question.matches("(?s).*(电量|充电).*")){
            String power=battery();
            values.add(power.isEmpty()?"暂时看不到电量":"电量 "+power);
        }
        if(question.matches("(?s).*(天气|气温|会下雨吗).*")){
            String w=weather();
            values.add(w.isEmpty()?Profile.line("facts1"):w);
        }
        return String.join("，",values);
    }
}
