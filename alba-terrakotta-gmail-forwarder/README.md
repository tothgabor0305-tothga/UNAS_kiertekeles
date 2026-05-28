# Alba-Terrakotta Gmail számlatovábbító

Ez a Google Apps Script 30 percenként ellenőrzi az új Gmail üzeneteket. Ha egy új email PDF csatolmányában egyszerre szerepel az `Alba-Terrakotta Kft` és a `Számla`, akkor az eredeti emailt továbbítja a PDF és egyéb csatolmányokkal együtt ide:

`albaterrakottakft-4941@inbox.wise.com`

## Aktiválás

1. Nyisd meg: https://script.google.com/
2. Kattints: `New project`.
3. A `Code.gs` fájl tartalmát töröld, majd másold be a helyi `Code.gs` teljes tartalmát.
4. A bal oldali fogaskeréknél kapcsold be: `Show "appsscript.json" manifest file in editor`.
5. Nyisd meg az `appsscript.json` fájlt, töröld a tartalmát, majd másold be a helyi `appsscript.json` teljes tartalmát.
6. A bal oldali `Services` / `+` résznél add hozzá a `Drive API` szolgáltatást. Ha verziót kér, válaszd a `v2` verziót. Ha a Drive API már szerepel a listában, ne add hozzá még egyszer.
7. Mentsd a projektet, például ezzel a névvel: `Alba-Terrakotta számla továbbítás`.
8. Felül a függvényválasztóban válaszd ki: `setup`.
9. Kattints a `Run` gombra.
10. Engedélyezd a kért Gmail, Drive, Docs és trigger jogosultságokat.

Ezután a script 30 percenként magától fut a Google-fiókodban, akkor is, ha a saját géped ki van kapcsolva.

## Ellenőrzés

Az első `setup` futás pillanatától számítanak az új levelek. Régebbi emaileket szándékosan nem továbbít.

Ha tesztelni szeretnéd:

1. Küldj magadnak egy új emailt PDF számlacsatolmánnyal, amelyben szerepel az `Alba-Terrakotta Kft`.
2. Apps Scriptben válaszd ki a `processNewInvoiceEmails` függvényt.
3. Kattints a `Run` gombra.
4. Nézd meg a `Executions` menüben, hogy volt-e továbbítás vagy hiba.

## Megjegyzések

- A script az újonnan érkező PDF csatolmányos leveleket vizsgálja.
- Ha az email tárgya tartalmazza a `Megrendelés érkezett` szöveget, a script biztosan kihagyja.
- A PDF-ekhez először gyors szövegolvasást próbál, majd Google Drive OCR-t használ.
- A feldolgozott Gmail üzenetazonosítókat Script Properties-ben tárolja, hogy ugyanazt az emailt ne küldje tovább újra.
- Ha egy PDF jelszóvédett, túl nagy, vagy az OCR nem tudja kiolvasni, a script nem fogja továbbítani.
