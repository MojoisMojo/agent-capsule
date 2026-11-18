"""Document operations used by the review skill. Run with python-docx 1.2 and openpyxl 3.1."""
import hashlib
import json
import sys
from zipfile import ZipFile
from xml.etree import ElementTree as ET

import docx
import openpyxl
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

FORMAT = '#,##0.00;[Red](#,##0.00)'
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
DOC = 'review.docx'
BOOK = 'budget.xlsx'


def formula(row):
    return f'=B{row}*VLOOKUP(A{row},Rates!$A$2:$B$3,2,0)'


def seed(owner):
    document = docx.Document()
    document.add_heading(owner + ' review', 0)
    document.add_paragraph('Initial observation for ' + owner + '.')
    document.add_table(rows=1, cols=2).rows[0].cells[0].text = 'Review log'
    document.save(DOC)
    book = openpyxl.Workbook()
    rates = book.active
    rates.title = 'Rates'
    for data in [('Item', 'Unit cost'), ('editing', 11), ('proof', 7)]:
        rates.append(data)
    entries = book.create_sheet('Entries')
    entries.append(('Item', 'Quantity', 'Amount'))
    entries.append(('editing', 2 if owner == 'Mentor' else 4))
    summary = book.create_sheet('Review')
    summary['A1'] = owner
    book.save(BOOK)


def edit(stage):
    document = docx.Document(DOC)
    book = openpyxl.load_workbook(BOOK)
    entries = book['Entries']
    if stage == 'checkpoint':
        p = document.add_paragraph(style='Heading 1')
        run = p.add_run('Evidence')
        document.add_comment(runs=run, text='Verify provenance before acceptance.', author='Reviewer', initials='RV')
        document.add_paragraph('The ledger preserves item-level evidence.', style='Body Text')
        entries['C2'] = formula(2)
        entries['C2'].number_format = FORMAT
        book['Review']['B2'] = '=SUM(Entries!C2:C2)'
    else:
        assert stage == 'finish'
        p = document.add_paragraph(style='Heading 2')
        p.add_run('Decision')
        # Tracked insertion remains a distinct w:ins node in the Word document.
        change = OxmlElement('w:ins')
        change.set(qn('w:id'), '21')
        change.set(qn('w:author'), 'Reviewer')
        change.set(qn('w:date'), '2026-01-01T00:00:00Z')
        run = p.add_run(' verified')
        change.append(run._r)
        p._p.append(change)
        cells = document.tables[0].add_row().cells
        cells[0].text, cells[1].text = 'Proof', 'Accepted'
        entries.append(('proof', 3, formula(3)))
        entries['C3'].number_format = FORMAT
        book['Review']['B2'] = '=SUM(Entries!C2:C3)'
        book['Review']['B2'].number_format = FORMAT
    document.save(DOC)
    book.save(BOOK)


def inspect(owner, stage):
    document = docx.Document(DOC)
    book = openpyxl.load_workbook(BOOK, data_only=False)
    completed = stage == 'finish'
    with ZipFile(DOC) as z:
        assert z.testzip() is None
        word_part = z.read('word/document.xml')
        word_part_sha = hashlib.sha256(word_part).hexdigest()
        xml = ET.fromstring(word_part)
        comment = ET.fromstring(z.read('word/comments.xml')).find(W+'comment')
        anchor_ids = [xml.find('.//'+W+tag).get(W+'id') for tag in ['commentRangeStart','commentRangeEnd','commentReference']]
        assert anchor_ids == [comment.get(W+'id')]*3
        assert ''.join(comment.itertext()) == 'Verify provenance before acceptance.'
        revision = xml.find('.//'+W+'ins')
        assert (revision is not None) == completed
        if completed:
            assert ''.join(revision.itertext()) == ' verified' and revision.get(W+'author') == 'Reviewer'
    with ZipFile(BOOK) as z:
        assert z.testzip() is None
        workbook_part_sha = hashlib.sha256(z.read('xl/workbook.xml')).hexdigest()
        for name in z.namelist():
            if name.endswith(('.xml', '.rels')):
                ET.fromstring(z.read(name))
    expected = [(owner+' review','Title'),('Initial observation for '+owner+'.','Normal'),('Evidence','Heading1'),
                ('The ledger preserves item-level evidence.','BodyText')]
    if completed:
        expected.append(('Decision','Heading2'))
    assert [(p.text,p.style.style_id) for p in document.paragraphs] == expected
    assert [c.text for c in document.tables[0].rows[0].cells] == ['Review log','']
    assert len(document.tables[0].rows) == 1+completed
    if completed:
        assert [c.text for c in document.tables[0].rows[1].cells] == ['Proof','Accepted']
    assert book.sheetnames == ['Rates','Entries','Review'] and book['Review']['A1'].value == owner
    assert book['Review']['B2'].value == ('=SUM(Entries!C2:C3)' if completed else '=SUM(Entries!C2:C2)')
    for row in range(2,4 if completed else 3):
        cell = book['Entries'][f'C{row}']
        assert cell.data_type == 'f' and cell.value == formula(row) and cell.number_format == FORMAT
    if completed:
        assert book['Review']['B2'].number_format == FORMAT
    print(json.dumps(dict(wordPartSha256=word_part_sha,workbookPartSha256=workbook_part_sha,owner=owner,styles=[style for _,style in expected],commentAnchored=True,trackedInsert=completed,tableRows=len(document.tables[0].rows),
        sheets={ws.title:list(ws.values) for ws in book},format=FORMAT,docxVersion=docx.__version__,openpyxlVersion=openpyxl.__version__)))


if __name__ == '__main__':
    operation, *args = sys.argv[1:]
    if operation == 'init':
        seed(*args)
    elif operation == 'inspect':
        inspect(*args)
    else:
        edit(operation)
