(function () {
  "use strict";

  var languages = String(navigator.languages || navigator.language);
  var first = /(?:^|,)(ja|en)/i.exec(languages);
  var wanted = first && first[1].toLowerCase() === "ja" ? "ja" : "en";
  var isBot = /bot|crawl|spider/i.test(navigator.userAgent);
  var isInside = document.referrer.indexOf(location.origin + "/") === 0;

  try {
    wanted = localStorage.getItem("lang") || wanted;
  } catch (error) {}

  if (document.documentElement.lang === "ja" && wanted === "en" && !isInside && !isBot) {
    location.replace("en/" + location.pathname.split("/").pop() + location.hash);
  }

  document.addEventListener("click", function (event) {
    var link = event.target.closest(".lang");
    if (!link) return;
    link.hash = location.hash;
    try {
      localStorage.setItem("lang", link.hreflang);
    } catch (error) {}
  });
})();
