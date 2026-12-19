; Pusula kurulum sihirbazı: karşılama sayfası ve yalnızca geçerli kullanıcıya kurulum (yönetici izni istemez).
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Pusula'ya hoş geldin"
  !define MUI_WELCOMEPAGE_TEXT "Pusula bilgisayarındaki dosyaları anında bulur, diskinde neyin yer kapladığını gösterir ve klasörlerini düzenli tutmana yardım eder.$\r$\n$\r$\nKurulum yönetici izni gerektirmez ve bir dakikadan kısa sürer.$\r$\n$\r$\nDevam etmek için İleri'ye bas."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend
