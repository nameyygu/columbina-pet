package cn.moon.pet;
final class PairCode {
    static String[] parse(String value)throws Exception{
        if(value==null||value.length()>200)throw new IllegalArgumentException();
        String[] parts=value.split("[|]",-1);
        if(parts.length!=4||!parts[0].equals("MOON2")||!parts[1].matches("PC|PHONE|LAN")||
           !parts[2].matches("[a-f0-9]{32}"))throw new IllegalArgumentException();
        String[] addresses=parts[3].split(",",-1);
        if(addresses.length>6)throw new IllegalArgumentException();
        if(!parts[3].isEmpty())for(String ip:addresses){
            if(ip.isEmpty())throw new IllegalArgumentException();
            Lan.address(ip);
        }
        return new String[]{"out",parts[1].equals("PC")?"电脑":parts[1].equals("PHONE")?"手机":"设备",parts[2],parts[3]};
    }
}
