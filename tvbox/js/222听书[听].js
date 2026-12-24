var rule={
    title:'222听书[听]',
    类型: '听书',
    host: 'http://www.222dyw.com',
    url: '/ys/1-fypage.html',
    searchUrl:'/search.php?page=fypage&searchword=**&searchtype=',
    searchable:2,//是否启用全局搜索,
    quickSearch:0,//是否启用快速搜索,
    filterable:0,//是否启用分类筛选,
    headers:{//网站的请求头,完整支持所有的,常带ua和cookies
        'User-Agent':'MOBILE_UA',
        // "Cookie": "searchneed=ok"
    },
    class_parse:'.type&&li;a&&Text;a&&href;ys/(.*?).html',
    cate_exclude:'原站',
    play_parse:true,
    limit:6,
    推荐:'.stui-pannel__bd&&ul;ul&&li;*;*;*;*',
double:true, // 推荐内容是否双层定位
一级:'.stui-vodlist&&li;a&&title;.lazyload&&data-original;.lazyload&&Text;a&&href',
二级:{"title":".stui-content__detail&&.detail&&Text;.stui-content__detail&&p,2&&Text","img":".lazyload&&data-original","desc":".stui-content__detail&&p&&Text","content":".detail-content&&Text","tabs":".stui-vodlist__head&&span","lists":".stui-vodlist__head&&ul:eq(#id)&&li"},
搜索:'*',
lazy:`js:
pdfh = jsp.pdfh;pdfa = jsp.pdfa;pd = jsp.pd;
        eval(pdfh(request(input,{}), '.stui-player__video&&script&&Html'))
    var url = now
        if (/\\.m4a|\\.mp3/.test(url)) {
            input = {
                jx: 0,
                url: url+'#isMusic=true#',
                parse: 0
            }
        } else {
            input
        }
    `,
}
